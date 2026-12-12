/**
 * Authentication (M2): separate staff and portal (nurse) accounts, each with
 * its own session table; password + mandatory TOTP MFA; rate limiting and
 * account lockout; every sign-in attempt is audited (privacy #5).
 *
 * Flow:
 *   1. signIn(email, password) -> a short-lived PENDING session (no access yet)
 *      and what comes next: MFA_ENROL (first sign-in) or MFA_VERIFY.
 *   2. startMfaEnrolment (first time only) -> secret + otpauth URI.
 *   3. verifyMfa(code) -> the pending session is revoked and a NEW full session
 *      token is issued (no session fixation). A nurse may ask to trust the
 *      device: later sign-ins on it still need the password but skip the code
 *      (signIn answers SIGNED_IN directly) until the device expires or is revoked.
 * Session lifetimes per portal (owner decision 2026-11-28, SystemSetting):
 *   staff  `auth.sessionIdleMinutes` (30) idle, `auth.sessionAbsoluteHours` (12)
 *   nurse  `auth.nurseSessionIdleMinutes` (14 h) idle, `auth.nurseSessionAbsoluteHours`
 * Changing email or password (and, once stored, payout details) always needs a
 * fresh MFA code (`verifyStepUp`), trusted device or not.
 * Tokens are random 256-bit values; only their SHA-256 is stored.
 */
import { CREDENTIAL_TYPES, type NurseRoleTier, type SystemSettings } from '@carebridge/domain';
import type { GoogleNurseSignUpInput, NurseSignUpInput } from '@carebridge/domain/schemas';
import { activePartnerMembership } from '../operations-data.ts';
import { auditAccount, redact } from '../audit.ts';
import {
  familyPrincipal,
  partnerPrincipal,
  loadSettings,
  nursePrincipal,
  staffPrincipal,
  type Principal,
  type ServiceContext,
} from '../context.ts';
import {
  AppError,
  ConflictError,
  BlockedError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../errors.ts';
import type { PortalAccountRow, SessionRow, StaffUserRow } from '../records.ts';
import { requestEmailVerification } from '../services/email-verification.ts';
import {
  decryptSecret,
  dummyPasswordHash,
  encryptSecret,
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
} from './crypto.ts';
import { RateLimiter } from './rate-limit.ts';
import { generateTotpSecret, otpauthUri, verifyTotp } from './totp.ts';

export type AccountKind = 'staff' | 'portal' | 'family' | 'partner';
type Account = StaffUserRow | PortalAccountRow;

function matchesKind(account: Account, kind: AccountKind): boolean {
  if (kind === 'staff') return 'roles' in account;
  const type = { portal: 'NURSE', family: 'FAMILY', partner: 'PARTNER' } as const;
  return 'type' in account && account.type === type[kind];
}

const PENDING_SESSION_MS = 10 * 60 * 1000;
const GENERIC_FAILURE = 'email or password is incorrect';

function repos(ctx: ServiceContext, kind: AccountKind) {
  return kind === 'staff'
    ? { accounts: ctx.repos.staffUsers, sessions: ctx.repos.staffSessions }
    : { accounts: ctx.repos.portalAccounts, sessions: ctx.repos.portalSessions };
}

async function auditAuth(
  ctx: ServiceContext,
  kind: AccountKind,
  account: Account | null,
  action: string,
  after: Record<string, unknown> = {},
) {
  const entry = {
    action,
    entityType: kind === 'staff' ? 'StaffUser' : 'PortalAccount',
    entityId: account?.id ?? null,
    after: redact(after),
  };
  if (kind === 'staff' && account) {
    await ctx.repos.audit.append({
      occurredAt: ctx.now(),
      actorType: 'STAFF',
      actorStaffId: account.id,
      actorPortalAccountId: null,
      ...entry,
      before: null,
      after: entry.after,
      ipAddress: ctx.request.ipAddress,
      userAgent: ctx.request.userAgent,
      requestId: ctx.request.requestId,
    });
  } else {
    await auditAccount(ctx, kind !== 'staff' ? (account?.id ?? null) : null, entry);
  }
}

/** Shared limiter state for one process (Phase 1; a shared store comes with Postgres). */
export interface AuthLimits {
  readonly perIp: RateLimiter;
  readonly perEmail: RateLimiter;
}

export function createAuthLimits(
  limits: { readonly perIp?: number; readonly perEmail?: number } = {},
): AuthLimits {
  const window = 15 * 60 * 1000;
  return {
    perIp: new RateLimiter(limits.perIp ?? 30, window),
    perEmail: new RateLimiter(limits.perEmail ?? 10, window),
  };
}

function throttle(ctx: ServiceContext, limits: AuthLimits, email: string) {
  const now = ctx.now();
  for (const [limiter, key] of [
    [limits.perIp, `ip:${ctx.request.ipAddress ?? 'unknown'}`],
    [limits.perEmail, `email:${email.toLowerCase()}`],
  ] as const) {
    const r = limiter.hit(key, now);
    if (!r.allowed) {
      throw new TooManyRequestsError(
        'Too many sign-in attempts. Try again later.',
        r.retryAfterSeconds,
      );
    }
  }
}

async function recordFailure(
  ctx: ServiceContext,
  kind: AccountKind,
  account: Account,
  settings: SystemSettings,
  reason: string,
) {
  const count = account.failedLoginCount + 1;
  const lock = count >= settings.authMaxFailedAttempts;
  const now = ctx.now();
  await repos(ctx, kind).accounts.update(account.id, {
    failedLoginCount: lock ? 0 : count,
    lockedUntil: lock
      ? new Date(now.getTime() + settings.authLockoutMinutes * 60_000)
      : account.lockedUntil,
  });
  await auditAuth(ctx, kind, account, lock ? 'auth.account.locked' : 'auth.signIn.failed', {
    reason,
    failedAttempts: count,
  });
}

/**
 * Failed attempts must be RECORDED (failure counter, lockout, audit entry)
 * even though the call fails, so the transaction returns the error instead of
 * throwing it (a throw would roll the record back) and it is thrown after commit.
 */
type Outcome<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error };
const fail = (error: Error): Outcome<never> => ({ ok: false, error });
const done = <T>(value: T): Outcome<T> => ({ ok: true, value });
function unwrap<T>(o: Outcome<T>): T {
  if (!o.ok) throw o.error;
  return o.value;
}

function isLocked(account: Account, now: Date): boolean {
  return account.lockedUntil !== null && account.lockedUntil.getTime() > now.getTime();
}

/** Idle and absolute session limits for one portal (staff vs nurse), from SystemSetting. */
export function sessionLimits(
  settings: SystemSettings,
  kind: AccountKind,
): { readonly idleMinutes: number; readonly absoluteHours: number } {
  return kind === 'staff'
    ? {
        idleMinutes: settings.authSessionIdleMinutes,
        absoluteHours: settings.authSessionAbsoluteHours,
      }
    : {
        idleMinutes: settings.authNurseSessionIdleMinutes,
        absoluteHours: settings.authNurseSessionAbsoluteHours,
      };
}

async function newSession(
  ctx: ServiceContext,
  kind: AccountKind,
  accountId: string,
  mfaVerified: boolean,
  settings: SystemSettings,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomToken();
  const now = ctx.now();
  const expiresAt = new Date(
    now.getTime() +
      (mfaVerified ? sessionLimits(settings, kind).absoluteHours * 3_600_000 : PENDING_SESSION_MS),
  );
  await repos(ctx, kind).sessions.insert({
    tokenHash: sha256(token),
    accountId,
    mfaVerifiedAt: mfaVerified ? now : null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt,
    revokedAt: null,
    ipAddress: ctx.request.ipAddress,
    userAgent: ctx.request.userAgent,
  });
  return { token, expiresAt };
}

/** A full session's token and when it ends (the cookie never outlives it). */
export interface IssuedSession {
  readonly token: string;
  readonly expiresAt: Date;
}

/** A trusted-device cookie token (nurse portal only). */
export interface IssuedDevice {
  readonly token: string;
  readonly expiresAt: Date;
}

/** Marks a successful sign-in on the account (shared by the code step and trusted devices). */
async function completeSignIn(ctx: ServiceContext, kind: AccountKind, account: Account) {
  await repos(ctx, kind).accounts.update(account.id, {
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: ctx.now(),
  });
}

/** The account's trusted device behind `deviceToken`, if it is still valid. */
async function validTrustedDevice(
  ctx: ServiceContext,
  accountId: string,
  deviceToken: string | null | undefined,
) {
  if (!deviceToken) return null;
  const device = await ctx.repos.portalTrustedDevices.findByTokenHash(sha256(deviceToken));
  if (
    !device ||
    device.accountId !== accountId ||
    device.revokedAt !== null ||
    device.expiresAt.getTime() <= ctx.now().getTime()
  ) {
    return null;
  }
  return device;
}

async function trustDevice(
  ctx: ServiceContext,
  account: Account,
  settings: SystemSettings,
): Promise<IssuedDevice> {
  const token = randomToken();
  const now = ctx.now();
  const expiresAt = new Date(now.getTime() + settings.authTrustedDeviceDays * 86_400_000);
  const device = await ctx.repos.portalTrustedDevices.insert({
    accountId: account.id,
    tokenHash: sha256(token),
    label: (ctx.request.userAgent ?? 'Unknown browser').slice(0, 120),
    createdAt: now,
    lastUsedAt: now,
    expiresAt,
    revokedAt: null,
  });
  await auditAuth(ctx, 'portal', account, 'auth.trustedDevice.added', {
    deviceId: device.id,
    expiresAt: expiresAt.toISOString(),
  });
  return { token, expiresAt };
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

export type SignInResult =
  | {
      /** A PENDING session token: it grants nothing until MFA succeeds. */
      readonly token: string;
      readonly expiresAt: Date;
      readonly next: 'MFA_ENROL' | 'MFA_VERIFY';
    }
  | {
      /** Nurse on a trusted device: a FULL session, no code step. */
      readonly token: string;
      readonly expiresAt: Date;
      readonly next: 'SIGNED_IN';
    };

/**
 * Step 1. `deviceToken` is the nurse's trusted-device cookie, if any: when it
 * is valid for THIS account the code step is skipped (the password never is).
 * Staff never have trusted devices.
 */
export async function signIn(
  ctx: ServiceContext,
  kind: AccountKind,
  input: { email: string; password: string },
  limits: AuthLimits,
  deviceToken: string | null = null,
): Promise<SignInResult> {
  throttle(ctx, limits, input.email);
  const outcome = await ctx.repos.transaction(async (): Promise<Outcome<SignInResult>> => {
    const settings = await loadSettings(ctx.repos);
    const { accounts } = repos(ctx, kind);
    const account = await accounts.findByEmail(input.email);
    const usable =
      account && !account.deletedAt && account.passwordHash !== null && matchesKind(account, kind);
    if (!usable) {
      // Same work and the same answer whether or not the account exists.
      await verifyPassword(input.password, await dummyPasswordHash());
      await auditAuth(ctx, kind, null, 'auth.signIn.failed', { reason: 'unknown account' });
      return fail(new UnauthorizedError(GENERIC_FAILURE, 'INVALID_CREDENTIALS'));
    }
    const now = ctx.now();
    if (isLocked(account, now)) {
      await auditAuth(ctx, kind, account, 'auth.signIn.refusedLocked');
      return fail(
        new UnauthorizedError(
          'Too many failed attempts. The account is locked for a few minutes; try again later.',
          'ACCOUNT_LOCKED',
        ),
      );
    }
    if (!(await verifyPassword(input.password, account.passwordHash as string))) {
      await recordFailure(ctx, kind, account, settings, 'wrong password');
      return fail(new UnauthorizedError(GENERIC_FAILURE, 'INVALID_CREDENTIALS'));
    }
    if (
      account.status === 'DISABLED' ||
      (kind === 'partner' && !(await activePartnerMembership(ctx.repos.operations, account.id)))
    ) {
      await auditAuth(ctx, kind, account, 'auth.signIn.failed', { reason: 'disabled' });
      return fail(new UnauthorizedError(GENERIC_FAILURE, 'INVALID_CREDENTIALS'));
    }
    if ('emailVerifiedAt' in account && account.emailVerifiedAt === null) {
      await auditAuth(ctx, kind, account, 'auth.signIn.failed', { reason: 'email not verified' });
      return fail(
        new UnauthorizedError(
          'Confirm your email address first: use the link we sent you.',
          'EMAIL_NOT_VERIFIED',
        ),
      );
    }
    if (kind === 'portal' && account.mfaEnabledAt) {
      const device = await validTrustedDevice(ctx, account.id, deviceToken);
      if (device) {
        await ctx.repos.portalTrustedDevices.update(device.id, { lastUsedAt: now });
        await completeSignIn(ctx, kind, account);
        const full = await newSession(ctx, kind, account.id, true, settings);
        await auditAuth(ctx, kind, account, 'auth.signIn.succeeded', {
          via: 'trustedDevice',
          deviceId: device.id,
        });
        return done({ ...full, next: 'SIGNED_IN' as const });
      }
    }
    const pending = await newSession(ctx, kind, account.id, false, settings);
    await auditAuth(ctx, kind, account, 'auth.password.accepted');
    return done({
      ...pending,
      next: account.mfaEnabledAt ? ('MFA_VERIFY' as const) : ('MFA_ENROL' as const),
    });
  });
  return unwrap(outcome);
}

async function pendingSession(ctx: ServiceContext, kind: AccountKind, token: string) {
  const { accounts, sessions } = repos(ctx, kind);
  const session = await sessions.findByTokenHash(sha256(token));
  const now = ctx.now();
  if (
    !session ||
    session.revokedAt ||
    session.mfaVerifiedAt ||
    session.expiresAt.getTime() <= now.getTime()
  ) {
    throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
  }
  const account = await accounts.get(session.accountId);
  if (!account || account.deletedAt || account.status !== 'ACTIVE' || !matchesKind(account, kind))
    throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
  if (isLocked(account, now)) {
    throw new UnauthorizedError('Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED');
  }
  return { session, account };
}

/** First sign-in: create the TOTP secret (encrypted at rest) for the authenticator app. */
export async function startMfaEnrolment(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string,
): Promise<{ secret: string; otpauthUri: string }> {
  return ctx.repos.transaction(async () => {
    const { account } = await pendingSession(ctx, kind, token);
    if (account.mfaEnabledAt) throw new BlockedError('MFA is already set up');
    const secret = generateTotpSecret();
    await repos(ctx, kind).accounts.update(account.id, {
      mfaSecretEnc: encryptSecret(secret, ctx.secretKey),
      mfaLastStep: null,
    });
    await auditAuth(ctx, kind, account, 'auth.mfa.enrolmentStarted');
    return { secret, otpauthUri: otpauthUri(secret, account.email) };
  });
}

export interface VerifyMfaResult {
  readonly session: IssuedSession;
  /** Set when a nurse asked to trust this device. */
  readonly device: IssuedDevice | null;
}

/**
 * Second factor: on success the pending session is replaced by a new full
 * session. `rememberDevice` (nurse portal only) also trusts this device for
 * `auth.trustedDeviceDays`.
 */
export async function verifyMfa(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string,
  code: string,
  limits: AuthLimits,
  options: { readonly rememberDevice?: boolean } = {},
): Promise<VerifyMfaResult> {
  if (options.rememberDevice && kind !== 'portal') {
    throw new BlockedError('trusted devices are available on the nurse portal only');
  }
  const outcome = await ctx.repos.transaction(async (): Promise<Outcome<VerifyMfaResult>> => {
    const settings = await loadSettings(ctx.repos);
    const { session, account } = await pendingSession(ctx, kind, token);
    throttle(ctx, limits, account.email);
    if (!account.mfaSecretEnc) throw new BlockedError('set up MFA first');
    const step = verifyTotp(
      decryptSecret(account.mfaSecretEnc, ctx.secretKey),
      code,
      ctx.now(),
      account.mfaLastStep,
    );
    if (step === null) {
      await recordFailure(ctx, kind, account, settings, 'wrong MFA code');
      return fail(
        new UnauthorizedError(
          'That code is not right. Check your authenticator app.',
          'INVALID_CODE',
        ),
      );
    }
    const now = ctx.now();
    const { accounts, sessions } = repos(ctx, kind);
    await accounts.update(account.id, {
      mfaEnabledAt: account.mfaEnabledAt ?? now,
      mfaLastStep: step,
    });
    await completeSignIn(ctx, kind, account);
    await sessions.update(session.id, { revokedAt: now });
    const full = await newSession(ctx, kind, account.id, true, settings);
    if (!account.mfaEnabledAt) await auditAuth(ctx, kind, account, 'auth.mfa.enrolled');
    await auditAuth(ctx, kind, account, 'auth.signIn.succeeded');
    const device = options.rememberDevice ? await trustDevice(ctx, account, settings) : null;
    return done({ session: full, device });
  });
  return unwrap(outcome);
}

// ---------------------------------------------------------------------------
// Step-up: a fresh MFA code for sensitive changes (owner decision 2026-11-28)
// ---------------------------------------------------------------------------

/** The caller must send a fresh MFA code with this change (403, code MFA_REQUIRED). */
export class StepUpRequiredError extends AppError {
  override readonly name = 'StepUpRequiredError';
  constructor(message = 'enter a code from your authenticator app to confirm this change') {
    super(403, 'MFA_REQUIRED', message);
  }
}

/**
 * Changing email, password or payout details ALWAYS needs a fresh TOTP code,
 * even on a trusted device and inside a valid session. Runs in its own
 * transaction so a wrong code is recorded (lockout counter, audit) even
 * though the change is refused; a code can't be replayed (mfaLastStep).
 */
export async function verifyStepUp(
  ctx: ServiceContext,
  kind: AccountKind,
  accountId: string,
  code: string | undefined,
  purpose: 'email.change' | 'password.change' | 'payout.details.change',
): Promise<void> {
  if (!code) throw new StepUpRequiredError();
  const outcome = await ctx.repos.transaction(async (): Promise<Outcome<null>> => {
    const settings = await loadSettings(ctx.repos);
    const account = await repos(ctx, kind).accounts.get(accountId);
    if (!account || account.deletedAt || !account.mfaSecretEnc || !account.mfaEnabledAt) {
      return fail(new UnauthorizedError('sign in again', 'SESSION_EXPIRED'));
    }
    if (isLocked(account, ctx.now())) {
      return fail(
        new UnauthorizedError('Too many failed attempts. Try again later.', 'ACCOUNT_LOCKED'),
      );
    }
    const step = verifyTotp(
      decryptSecret(account.mfaSecretEnc, ctx.secretKey),
      code,
      ctx.now(),
      account.mfaLastStep,
    );
    if (step === null) {
      await recordFailure(ctx, kind, account, settings, `wrong MFA code (${purpose})`);
      return fail(
        new AppError(403, 'INVALID_CODE', 'That code is not right. Check your authenticator app.'),
      );
    }
    await repos(ctx, kind).accounts.update(account.id, { mfaLastStep: step, failedLoginCount: 0 });
    await auditAuth(ctx, kind, account, 'auth.stepUp.succeeded', { purpose });
    return done(null);
  });
  unwrap(outcome);
}

// ---------------------------------------------------------------------------
// Password change (needs the current password AND a fresh code)
// ---------------------------------------------------------------------------

export async function changePassword(
  ctx: ServiceContext,
  kind: AccountKind,
  sessionToken: string | null,
  input: { currentPassword: string; newPassword: string; code?: string | undefined },
): Promise<void> {
  const active = await activeSession(ctx, kind, sessionToken);
  if (!active) throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
  const { session, account } = active;
  // The current password is checked first; a wrong one counts towards lockout.
  const checked = await ctx.repos.transaction(async (): Promise<Outcome<null>> => {
    const settings = await loadSettings(ctx.repos);
    if (!(await verifyPassword(input.currentPassword, account.passwordHash ?? ''))) {
      await recordFailure(ctx, kind, account, settings, 'wrong current password');
      return fail(new AppError(403, 'INVALID_PASSWORD', 'Your current password is not right.'));
    }
    return done(null);
  });
  unwrap(checked);
  await verifyStepUp(ctx, kind, account.id, input.code, 'password.change');
  const passwordHash = await hashPassword(input.newPassword);
  await ctx.repos.transaction(async () => {
    const now = ctx.now();
    const { accounts, sessions } = repos(ctx, kind);
    await accounts.update(account.id, { passwordHash });
    // Every OTHER session ends, and no device stays trusted.
    await sessions.revokeAllForAccount(account.id, now);
    await sessions.update(session.id, { revokedAt: null });
    if (kind === 'portal')
      await ctx.repos.portalTrustedDevices.revokeAllForAccount(account.id, now);
    await auditAuth(ctx, kind, account, 'auth.password.changed', {
      otherSessionsRevoked: true,
      trustedDevicesRevoked: kind === 'portal',
    });
  });
}

// ---------------------------------------------------------------------------
// Trusted devices (nurse portal)
// ---------------------------------------------------------------------------

export interface TrustedDeviceDto {
  readonly id: string;
  readonly label: string;
  readonly createdAt: string;
  readonly lastUsedAt: string;
  readonly expiresAt: string;
  /** The device this request came from. */
  readonly current: boolean;
}

/** The signed-in nurse's devices that are still trusted (whitelisted fields only). */
export async function listTrustedDevices(
  ctx: ServiceContext,
  currentDeviceToken: string | null,
): Promise<TrustedDeviceDto[]> {
  if (ctx.principal.kind !== 'nurse') throw new UnauthorizedError('nurse sign-in required');
  const now = ctx.now().getTime();
  const currentHash = currentDeviceToken ? sha256(currentDeviceToken) : null;
  const rows = await ctx.repos.portalTrustedDevices.listByAccount(ctx.principal.portalAccountId);
  return rows
    .filter((d) => d.revokedAt === null && d.expiresAt.getTime() > now)
    .map((d) => ({
      id: d.id,
      label: d.label,
      createdAt: d.createdAt.toISOString(),
      lastUsedAt: d.lastUsedAt.toISOString(),
      expiresAt: d.expiresAt.toISOString(),
      current: d.tokenHash === currentHash,
    }));
}

/** Stop trusting one of the nurse's own devices (another nurse's answers 404). */
export async function revokeTrustedDevice(ctx: ServiceContext, deviceId: string): Promise<void> {
  if (ctx.principal.kind !== 'nurse') throw new UnauthorizedError('nurse sign-in required');
  const accountId = ctx.principal.portalAccountId;
  await ctx.repos.transaction(async () => {
    const devices = await ctx.repos.portalTrustedDevices.listByAccount(accountId);
    const device = devices.find((d) => d.id === deviceId);
    if (!device) throw new NotFoundError('device not found');
    if (device.revokedAt) return;
    await ctx.repos.portalTrustedDevices.update(device.id, { revokedAt: ctx.now() });
    await auditAccount(ctx, accountId, {
      action: 'auth.trustedDevice.revoked',
      entityType: 'PortalTrustedDevice',
      entityId: device.id,
    });
  });
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/**
 * A full, unexpired session and its active account, or null. A session past
 * its portal's idle or absolute limit is revoked on the spot.
 */
async function activeSession(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string | null,
): Promise<{ session: SessionRow; account: Account } | null> {
  if (!token) return null;
  const settings = await loadSettings(ctx.repos);
  const { accounts, sessions } = repos(ctx, kind);
  const session = await sessions.findByTokenHash(sha256(token));
  const now = ctx.now();
  if (!session || session.revokedAt || !session.mfaVerifiedAt) return null;
  const { idleMinutes } = sessionLimits(settings, kind);
  if (
    session.expiresAt.getTime() <= now.getTime() ||
    session.lastSeenAt.getTime() + idleMinutes * 60_000 <= now.getTime()
  ) {
    await ctx.repos.transaction(() => sessions.update(session.id, { revokedAt: now }));
    return null;
  }
  const account = await accounts.get(session.accountId);
  if (!account || account.deletedAt || account.status !== 'ACTIVE' || !matchesKind(account, kind))
    return null;
  return { session, account };
}

/** The principal behind a full session, or null (expired, revoked, MFA missing...). */
export async function resolveSession(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string | null,
): Promise<Principal | null> {
  const active = await activeSession(ctx, kind, token);
  if (!active) return null;
  const { session, account } = active;
  const now = ctx.now();
  if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
    await ctx.repos.transaction(() =>
      repos(ctx, kind).sessions.update(session.id, { lastSeenAt: now }),
    );
  }
  if (kind === 'staff') {
    const staff = account as StaffUserRow;
    return staffPrincipal(
      staff.id,
      staff.roles,
      staff.reconciliationDelegatedUntil && staff.reconciliationDelegatedUntil > now
        ? ['RECONCILIATION_APPROVAL']
        : [],
    );
  }
  if (kind === 'family') {
    const [contact] = await ctx.repos.operations.contacts.find({
      portalAccountId: account.id,
      isPrimaryPayer: true,
      deletedAt: null,
    });
    return contact ? familyPrincipal(contact.householdId, account.id) : null;
  }
  if (kind === 'partner') {
    const membership = await activePartnerMembership(ctx.repos.operations, account.id);
    return membership ? partnerPrincipal(membership.partner.id, account.id) : null;
  }
  const nurse = await ctx.repos.nurses.findByPortalAccountId(account.id);
  return nurse && !nurse.deletedAt ? nursePrincipal(nurse.id, account.id) : null;
}

export async function signOut(ctx: ServiceContext, kind: AccountKind, token: string | null) {
  if (!token) return;
  await ctx.repos.transaction(async () => {
    const { sessions, accounts } = repos(ctx, kind);
    const session: SessionRow | null = await sessions.findByTokenHash(sha256(token));
    if (!session || session.revokedAt) return;
    const account = await accounts.get(session.accountId);
    if (!account || !matchesKind(account, kind)) return;
    await sessions.update(session.id, { revokedAt: ctx.now() });
    await auditAuth(ctx, kind, account, 'auth.signedOut');
  });
}

// ---------------------------------------------------------------------------
// Applicant sign-up (acceptance criterion 1)
// ---------------------------------------------------------------------------

/**
 * Creates the portal account (unverified), the nurse profile in stage
 * Applied and the four empty credentials, then emails a verification link.
 * The answer is the same whether or not the email is already registered.
 */
export async function nurseSignUp(
  ctx: ServiceContext,
  input: NurseSignUpInput,
  limits: AuthLimits,
): Promise<{ ok: true }> {
  throttle(ctx, limits, input.email);
  const passwordHash = await hashPassword(input.password);
  return ctx.repos.transaction(async () => {
    const existing =
      (await ctx.repos.portalAccounts.findByEmail(input.email)) ??
      (await ctx.repos.portalAccounts.findByPendingEmail(input.email));
    if (existing) {
      await auditAccount(ctx, existing.id, {
        action: 'auth.signUp.duplicateEmail',
        entityType: 'PortalAccount',
        entityId: existing.id,
      });
      await ctx.integrations.messenger.email(
        {
          to: input.email,
          subject: 'You already have a CareBridge account',
          text: 'Someone tried to create a CareBridge account with this email address. If it was you, sign in instead (or reset your password).',
        },
        { emailConsent: true, smsConsent: false },
      );
      return { ok: true };
    }
    const account = await createNurseAccount(ctx, input, passwordHash, null);
    await requestEmailVerification(ctx, account.id, input.email);
    return { ok: true };
  });
}

export interface GoogleIdentity {
  readonly email: string;
  readonly subject: string;
}

async function createNurseAccount(
  ctx: ServiceContext,
  input: GoogleNurseSignUpInput & { email: string },
  passwordHash: string | null,
  googleSubject: string | null,
) {
  const now = ctx.now();
  const account = await ctx.repos.portalAccounts.insert({
    type: 'NURSE',
    email: input.email,
    emailVerifiedAt: googleSubject ? now : null,
    googleSubject,
    pendingEmail: null,
    phone: input.phone,
    status: googleSubject ? 'ACTIVE' : 'INVITED',
    passwordHash,
    mfaSecretEnc: null,
    mfaEnabledAt: null,
    mfaLastStep: null,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    emailConsent: input.emailConsent ?? false,
    emailConsentAt: input.emailConsent ? now : null,
    smsConsent: input.smsConsent ?? false,
    smsConsentAt: input.smsConsent ? now : null,
    deletedAt: null,
  });
  const nurse = await ctx.repos.nurses.insert({
    portalAccountId: account.id,
    legalName: input.legalName,
    displayName: input.legalName,
    roleTier: input.roleTier as NurseRoleTier,
    stage: 'APPLIED',
    stageChangedAt: now,
    zoneId: null,
    languages: [],
    specialties: [],
    availability: [],
    hourlyRateCents: null,
    taxFormsComplete: false,
    taxFormsCompletedAt: null,
    benchHoldReason: null,
    benchHoldSource: null,
    benchHoldStartedAt: null,
    benchHoldLiftReason: null,
    benchHoldLiftRequires: [],
    reactivatedAt: null,
    deletedAt: null,
  });
  for (const type of CREDENTIAL_TYPES) {
    await ctx.repos.credentials.insert({
      nurseId: nurse.id,
      type,
      status: 'MISSING',
      issuedOn: null,
      expiresOn: null,
      verifiedById: null,
      verifiedAt: null,
      rejectionReason: null,
    });
  }
  await auditAccount(ctx, account.id, {
    action: 'auth.signUp',
    entityType: 'NurseProfile',
    entityId: nurse.id,
    after: { stage: 'APPLIED', roleTier: input.roleTier, emailConsent: account.emailConsent },
  });
  return account;
}

export async function googleNurseSignUp(
  ctx: ServiceContext,
  identity: GoogleIdentity,
  input: GoogleNurseSignUpInput,
  limits: AuthLimits,
) {
  throttle(ctx, limits, identity.email);
  return ctx.repos.transaction(async () => {
    const accounts = ctx.repos.portalAccounts;
    if (
      (await accounts.findByGoogleSubject(identity.subject)) ||
      (await accounts.findByEmail(identity.email)) ||
      (await accounts.findByPendingEmail(identity.email))
    )
      throw new ConflictError('An account already exists. Sign in with your existing account.');
    const account = await createNurseAccount(
      ctx,
      { ...input, email: identity.email },
      null,
      identity.subject,
    );
    return googlePending(ctx, 'portal', account);
  });
}

async function googlePending(ctx: ServiceContext, kind: AccountKind, account: Account) {
  const session = await newSession(ctx, kind, account.id, false, await loadSettings(ctx.repos));
  await auditAuth(ctx, kind, account, 'auth.google.accepted');
  return {
    ...session,
    next: account.mfaEnabledAt ? ('MFA_VERIFY' as const) : ('MFA_ENROL' as const),
  };
}

export async function googleSignIn(
  ctx: ServiceContext,
  kind: AccountKind,
  identity: GoogleIdentity,
  limits: AuthLimits,
) {
  throttle(ctx, limits, identity.email);
  return ctx.repos
    .transaction(async () => {
      const linked =
        kind === 'portal'
          ? await ctx.repos.portalAccounts.findByGoogleSubject(identity.subject)
          : null;
      const account = linked ?? (await repos(ctx, kind).accounts.findByEmail(identity.email));
      if (
        !account ||
        !matchesKind(account, kind) ||
        account.deletedAt ||
        account.status !== 'ACTIVE' ||
        isLocked(account, ctx.now()) ||
        ('emailVerifiedAt' in account && !account.emailVerifiedAt) ||
        ('type' in account &&
          account.googleSubject &&
          account.googleSubject !== identity.subject) ||
        (!linked && !account.mfaEnabledAt) ||
        (kind === 'partner' && !(await activePartnerMembership(ctx.repos.operations, account.id)))
      ) {
        await auditAuth(ctx, kind, null, 'auth.google.refused');
        return fail(
          new UnauthorizedError(
            'Use your existing CareBridge sign-in and set up your authenticator first.',
            'GOOGLE_ACCOUNT_UNAVAILABLE',
          ),
        );
      }
      return done(await googlePending(ctx, kind, account));
    })
    .then(unwrap);
}

/**
 * AUTOMATED TESTS ONLY: a full session without password or MFA. Reachable
 * only through /api/test/session, which exists only in test mode (never in
 * production and never with ALLOW_REAL_PHI=true).
 */
export async function issueTestSession(
  ctx: ServiceContext,
  kind: AccountKind,
  email: string,
): Promise<string | null> {
  return ctx.repos.transaction(async () => {
    const account = await repos(ctx, kind).accounts.findByEmail(email);
    if (!account) return null;
    const settings = await loadSettings(ctx.repos);
    const { token } = await newSession(ctx, kind, account.id, true, settings);
    await auditAuth(ctx, kind, account, 'auth.testSession.issued');
    return token;
  });
}
