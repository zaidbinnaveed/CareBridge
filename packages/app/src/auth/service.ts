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
 *      token is issued (no session fixation).
 * Sessions expire after `auth.sessionIdleMinutes` of inactivity and never
 * outlive `auth.sessionAbsoluteHours`. Tokens are random 256-bit values;
 * only their SHA-256 is stored.
 */
import { CREDENTIAL_TYPES, type NurseRoleTier, type SystemSettings } from '@carebridge/domain';
import type { NurseSignUpInput } from '@carebridge/domain/schemas';
import { auditAccount, redact } from '../audit.ts';
import {
  loadSettings,
  nursePrincipal,
  staffPrincipal,
  type Principal,
  type ServiceContext,
} from '../context.ts';
import { BlockedError, TooManyRequestsError, UnauthorizedError } from '../errors.ts';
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

export type AccountKind = 'staff' | 'portal';
type Account = StaffUserRow | PortalAccountRow;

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
    await auditAccount(ctx, kind === 'portal' ? (account?.id ?? null) : null, entry);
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

async function newSession(
  ctx: ServiceContext,
  kind: AccountKind,
  accountId: string,
  mfaVerified: boolean,
  settings: SystemSettings,
) {
  const token = randomToken();
  const now = ctx.now();
  await repos(ctx, kind).sessions.insert({
    tokenHash: sha256(token),
    accountId,
    mfaVerifiedAt: mfaVerified ? now : null,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(
      now.getTime() +
        (mfaVerified ? settings.authSessionAbsoluteHours * 3_600_000 : PENDING_SESSION_MS),
    ),
    revokedAt: null,
    ipAddress: ctx.request.ipAddress,
    userAgent: ctx.request.userAgent,
  });
  return token;
}

// ---------------------------------------------------------------------------
// Sign-in
// ---------------------------------------------------------------------------

export interface SignInResult {
  /** A PENDING session token: it grants nothing until MFA succeeds. */
  readonly token: string;
  readonly next: 'MFA_ENROL' | 'MFA_VERIFY';
}

export async function signIn(
  ctx: ServiceContext,
  kind: AccountKind,
  input: { email: string; password: string },
  limits: AuthLimits,
): Promise<SignInResult> {
  throttle(ctx, limits, input.email);
  const outcome = await ctx.repos.transaction(async (): Promise<Outcome<SignInResult>> => {
    const settings = await loadSettings(ctx.repos);
    const { accounts } = repos(ctx, kind);
    const account = await accounts.findByEmail(input.email);
    const usable =
      account &&
      !account.deletedAt &&
      account.passwordHash !== null &&
      (kind === 'staff' || (account as PortalAccountRow).type === 'NURSE');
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
    if (account.status === 'DISABLED') {
      await auditAuth(ctx, kind, account, 'auth.signIn.failed', { reason: 'disabled' });
      return fail(new UnauthorizedError(GENERIC_FAILURE, 'INVALID_CREDENTIALS'));
    }
    if (kind === 'portal' && (account as PortalAccountRow).emailVerifiedAt === null) {
      await auditAuth(ctx, kind, account, 'auth.signIn.failed', { reason: 'email not verified' });
      return fail(
        new UnauthorizedError(
          'Confirm your email address first: use the link we sent you.',
          'EMAIL_NOT_VERIFIED',
        ),
      );
    }
    const token = await newSession(ctx, kind, account.id, false, settings);
    await auditAuth(ctx, kind, account, 'auth.password.accepted');
    return done({ token, next: account.mfaEnabledAt ? 'MFA_VERIFY' : 'MFA_ENROL' });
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
  if (!account || account.deletedAt)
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

/** Second factor: on success the pending session is replaced by a new full session. */
export async function verifyMfa(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string,
  code: string,
  limits: AuthLimits,
): Promise<{ token: string }> {
  const outcome = await ctx.repos.transaction(async (): Promise<Outcome<{ token: string }>> => {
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
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: now,
    });
    await sessions.update(session.id, { revokedAt: now });
    const full = await newSession(ctx, kind, account.id, true, settings);
    if (!account.mfaEnabledAt) await auditAuth(ctx, kind, account, 'auth.mfa.enrolled');
    await auditAuth(ctx, kind, account, 'auth.signIn.succeeded');
    return done({ token: full });
  });
  return unwrap(outcome);
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** The principal behind a full session, or null (expired, revoked, MFA missing...). */
export async function resolveSession(
  ctx: ServiceContext,
  kind: AccountKind,
  token: string | null,
): Promise<Principal | null> {
  if (!token) return null;
  const settings = await loadSettings(ctx.repos);
  const { accounts, sessions } = repos(ctx, kind);
  const session = await sessions.findByTokenHash(sha256(token));
  const now = ctx.now();
  if (!session || session.revokedAt || !session.mfaVerifiedAt) return null;
  if (
    session.expiresAt.getTime() <= now.getTime() ||
    session.lastSeenAt.getTime() + settings.authSessionIdleMinutes * 60_000 <= now.getTime()
  ) {
    await ctx.repos.transaction(() => sessions.update(session.id, { revokedAt: now }));
    return null;
  }
  const account = await accounts.get(session.accountId);
  if (!account || account.deletedAt || account.status !== 'ACTIVE') return null;
  if (now.getTime() - session.lastSeenAt.getTime() > 60_000) {
    await ctx.repos.transaction(() => sessions.update(session.id, { lastSeenAt: now }));
  }
  if (kind === 'staff') {
    const staff = account as StaffUserRow;
    return staffPrincipal(staff.id, staff.roles);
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
    await sessions.update(session.id, { revokedAt: ctx.now() });
    await auditAuth(ctx, kind, await accounts.get(session.accountId), 'auth.signedOut');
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
    const now = ctx.now();
    const account = await ctx.repos.portalAccounts.insert({
      type: 'NURSE',
      email: input.email,
      emailVerifiedAt: null,
      pendingEmail: null,
      phone: input.phone,
      status: 'INVITED',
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
      displayName: input.displayName,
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
    await requestEmailVerification(ctx, account.id, input.email);
    return { ok: true };
  });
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
    const token = await newSession(ctx, kind, account.id, true, settings);
    await auditAuth(ctx, kind, account, 'auth.testSession.issued');
    return token;
  });
}
