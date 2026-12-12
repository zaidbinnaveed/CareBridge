import { describe, expect, it } from 'vitest';
import { contextFor } from '../app.ts';
import type { RequestMeta } from '../context.ts';
import {
  DEV_PASSWORD,
  DEV_TOTP_SECRET,
  DAY,
  HOUR,
  MIN,
  createHarness,
  type Harness,
} from '../test/harness.ts';
import * as onboarding from '../services/onboarding.ts';
import * as auth from './service.ts';
import { totpCode } from './totp.ts';

const meta: RequestMeta = { requestId: 'r', ipAddress: '203.0.113.9', userAgent: 'test' };
const anon = (h: Harness, ip = meta.ipAddress) =>
  contextFor(h.deps, { kind: 'anonymous' }, { ...meta, ipAddress: ip });

async function fullSignIn(
  h: Harness,
  kind: auth.AccountKind,
  email: string,
  limits = auth.createAuthLimits(),
) {
  const pending = await auth.signIn(anon(h), kind, { email, password: DEV_PASSWORD }, limits);
  expect(pending.next).toBe('MFA_VERIFY');
  // A pending session grants nothing.
  expect(await auth.resolveSession(anon(h), kind, pending.token)).toBeNull();
  const full = await auth.verifyMfa(
    anon(h),
    kind,
    pending.token,
    totpCode(DEV_TOTP_SECRET, h.now),
    limits,
  );
  return full.session.token;
}

describe('M2 auth: password + mandatory TOTP MFA (N-1.1)', () => {
  it('a nurse signs in with password and code and gets a session scoped to their own nurse id', async () => {
    const h = await createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    const principal = await auth.resolveSession(anon(h), 'portal', token);
    expect(principal).toMatchObject({ kind: 'nurse', nurseId: (await h.nurseByName('Bella'))!.id });
    const actions = (await h.tables.audit.all()).map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['auth.password.accepted', 'auth.signIn.succeeded']),
    );
  });

  it('staff and portal accounts are separate: a staff token is not a nurse session and vice versa', async () => {
    const h = await createHarness(undefined, { auth: true });
    const staffToken = await fullSignIn(h, 'staff', 'coordinator@carebridge.test');
    expect(await auth.resolveSession(anon(h), 'staff', staffToken)).toMatchObject({
      kind: 'staff',
      actor: { roles: ['CARE_COORDINATOR'] },
    });
    expect(await auth.resolveSession(anon(h), 'portal', staffToken)).toBeNull();
    // A nurse email cannot sign in to the staff side.
    await expect(
      auth.signIn(
        anon(h),
        'staff',
        { email: 'bella.bench@nurse.test', password: DEV_PASSWORD },
        auth.createAuthLimits(),
      ),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('the same generic answer for an unknown email and a wrong password', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits();
    const unknown = auth.signIn(
      anon(h),
      'portal',
      { email: 'nobody@nurse.test', password: 'x' },
      limits,
    );
    const wrong = auth.signIn(
      anon(h),
      'portal',
      { email: 'bella.bench@nurse.test', password: 'x' },
      limits,
    );
    await expect(unknown).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'email or password is incorrect',
    });
    await expect(wrong).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      message: 'email or password is incorrect',
    });
  });

  it('locks the account after 5 failures (password or code) for 15 minutes', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits();
    for (let i = 0; i < 5; i++) {
      await expect(
        auth.signIn(
          anon(h),
          'portal',
          { email: 'ben.bench@nurse.test', password: 'wrong' },
          limits,
        ),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }
    await expect(
      auth.signIn(
        anon(h),
        'portal',
        { email: 'ben.bench@nurse.test', password: DEV_PASSWORD },
        limits,
      ),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
    expect((await h.tables.audit.all()).some((a) => a.action === 'auth.account.locked')).toBe(true);
    h.advance(16 * MIN);
    await expect(fullSignIn(h, 'portal', 'ben.bench@nurse.test', limits)).resolves.toBeTruthy();
  });

  it('wrong MFA codes count toward the lockout and codes cannot be replayed', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits();
    const pending = await auth.signIn(
      anon(h),
      'portal',
      { email: 'ben.bench@nurse.test', password: DEV_PASSWORD },
      limits,
    );
    await expect(
      auth.verifyMfa(anon(h), 'portal', pending.token, '000000', limits),
    ).rejects.toMatchObject({
      code: 'INVALID_CODE',
    });
    const code = totpCode(DEV_TOTP_SECRET, h.now);
    await auth.verifyMfa(anon(h), 'portal', pending.token, code, limits);
    const again = await auth.signIn(
      anon(h),
      'portal',
      { email: 'ben.bench@nurse.test', password: DEV_PASSWORD },
      limits,
    );
    await expect(
      auth.verifyMfa(anon(h), 'portal', again.token, code, limits),
    ).rejects.toMatchObject({
      code: 'INVALID_CODE',
    });
  });

  it('rate-limits sign-in attempts per IP address', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits({ perIp: 5 });
    let limited = false;
    for (let i = 0; i < 10 && !limited; i++) {
      try {
        await auth.signIn(
          anon(h),
          'portal',
          { email: `user${i}@nurse.test`, password: 'x' },
          limits,
        );
      } catch (e) {
        limited = (e as { code: string }).code === 'RATE_LIMITED';
      }
    }
    expect(limited).toBe(true);
    // Another address is unaffected.
    await expect(fullSignIn(h, 'portal', 'bella.bench@nurse.test', limits)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    const other = await auth.signIn(
      anon(h, '198.51.100.7'),
      'portal',
      { email: 'bella.bench@nurse.test', password: DEV_PASSWORD },
      limits,
    );
    expect(other.next).toBe('MFA_VERIFY');
  });

  it('staff sessions expire after 30 idle minutes and after 12 hours in any case', async () => {
    const h = await createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'staff', 'ops.exec@carebridge.test');
    h.advance(29 * MIN);
    expect(await auth.resolveSession(anon(h), 'staff', token)).not.toBeNull();
    h.advance(31 * MIN);
    expect(await auth.resolveSession(anon(h), 'staff', token)).toBeNull();

    const busy = await fullSignIn(h, 'staff', 'ops.exec@carebridge.test');
    for (let i = 0; i < 26; i++) {
      h.advance(29 * MIN);
      await auth.resolveSession(anon(h), 'staff', busy);
    }
    expect(await auth.resolveSession(anon(h), 'staff', busy)).toBeNull();
  });

  it('nurse sessions survive 14 idle hours (a whole shift) and end after 24 hours in any case', async () => {
    const h = await createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    h.advance(14 * HOUR - MIN);
    expect(await auth.resolveSession(anon(h), 'portal', token)).not.toBeNull();
    h.advance(14 * HOUR + MIN);
    expect(await auth.resolveSession(anon(h), 'portal', token)).toBeNull();

    const busy = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    for (let i = 0; i < 4; i++) {
      h.advance(6 * HOUR - MIN);
      expect(await auth.resolveSession(anon(h), 'portal', busy)).not.toBeNull();
    }
    h.advance(5 * MIN);
    expect(await auth.resolveSession(anon(h), 'portal', busy)).toBeNull();
  });

  it('session lengths are read from SystemSetting, not hard-coded', async () => {
    const h = await createHarness(undefined, { auth: true });
    await h.setSetting('auth.nurseSessionIdleMinutes', 60);
    const token = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    h.advance(61 * MIN);
    expect(await auth.resolveSession(anon(h), 'portal', token)).toBeNull();
  });

  it('sign-out revokes the session', async () => {
    const h = await createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'staff', 'ops.exec@carebridge.test');
    await auth.signOut(anon(h), 'staff', token);
    expect(await auth.resolveSession(anon(h), 'staff', token)).toBeNull();
  });
});

describe('Acceptance 1: applicant sign-up, email verification and MFA enrolment', () => {
  it('signs up, verifies the email, enrols an authenticator and reaches the portal', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits();
    await auth.nurseSignUp(
      anon(h),
      {
        legalName: 'Nina Newcomer',
        displayName: 'Nina',
        email: 'nina@nurse.test',
        phone: '+1 555 0190',
        roleTier: 'RN',
        password: 'a long new passphrase',
        emailConsent: true,
        smsConsent: false,
      },
      limits,
    );
    const nina = (await h.nurseByName('Nina Newcomer'))!;
    expect(nina).toMatchObject({
      legalName: 'Nina Newcomer',
      displayName: 'Nina Newcomer',
      stage: 'APPLIED',
    });
    // Not before the email is verified.
    await expect(
      auth.signIn(
        anon(h),
        'portal',
        { email: 'nina@nurse.test', password: 'a long new passphrase' },
        limits,
      ),
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    const mail = h.fakes.messaging.emailOutbox.find((m) => m.to === 'nina@nurse.test');
    const token = /token=([\w-]+)/.exec(mail?.text ?? '')?.[1] as string;
    const { verifyEmail } = await import('../services/email-verification.ts');
    await verifyEmail(anon(h), token);

    const pending = await auth.signIn(
      anon(h),
      'portal',
      { email: 'nina@nurse.test', password: 'a long new passphrase' },
      limits,
    );
    expect(pending.next).toBe('MFA_ENROL');
    const { secret, otpauthUri } = await auth.startMfaEnrolment(anon(h), 'portal', pending.token);
    expect(otpauthUri).toContain(secret);
    expect((await h.tables.portalAccounts.get(nina.portalAccountId))?.mfaSecretEnc).not.toContain(
      secret,
    );
    const {
      session: { token: session },
    } = await auth.verifyMfa(anon(h), 'portal', pending.token, totpCode(secret, h.now), limits);
    const principal = await auth.resolveSession(anon(h), 'portal', session);
    expect(principal).toMatchObject({ kind: 'nurse', nurseId: nina.id });
    const me = await onboarding.getMe(contextFor(h.deps, principal!));
    expect(me).toMatchObject({
      displayName: 'Nina Newcomer',
      stage: 'APPLIED',
      emailConsent: true,
    });
  });

  it('signing up with a registered email reveals nothing and creates nothing', async () => {
    const h = await createHarness(undefined, { auth: true });
    const before = (await h.tables.nurses.all()).length;
    const r = await auth.nurseSignUp(
      anon(h),
      {
        legalName: 'Copy Cat',
        displayName: 'Copy',
        email: 'bella.bench@nurse.test',
        phone: '+1 555 0191',
        roleTier: 'RN',
        password: 'a long new passphrase',
        emailConsent: false,
        smsConsent: false,
      },
      auth.createAuthLimits(),
    );
    expect(r).toEqual({ ok: true });
    expect(await h.tables.nurses.all()).toHaveLength(before);
  });
});

describe('Owner decision 2026-11-28: trusted devices and step-up MFA', () => {
  const BELLA = 'bella.bench@nurse.test';
  const code = (h: Harness) => totpCode(DEV_TOTP_SECRET, h.now);
  const pw = (email: string, password = DEV_PASSWORD) => ({ email, password });

  /** Signs in with the code, optionally trusting the device; returns session + device tokens. */
  async function signInRemembering(h: Harness, rememberDevice: boolean) {
    const limits = auth.createAuthLimits();
    const pending = await auth.signIn(anon(h), 'portal', pw(BELLA), limits);
    expect(pending.next).toBe('MFA_VERIFY');
    return auth.verifyMfa(anon(h), 'portal', pending.token, code(h), limits, { rememberDevice });
  }

  it('a trusted device skips the code (never the password) for 30 days', async () => {
    const h = await createHarness(undefined, { auth: true });
    const first = await signInRemembering(h, true);
    expect(first.device).not.toBeNull();
    expect(first.device!.expiresAt.getTime() - h.now.getTime()).toBe(30 * DAY);

    h.advance(10 * DAY);
    const limits = auth.createAuthLimits();
    const again = await auth.signIn(anon(h), 'portal', pw(BELLA), limits, first.device!.token);
    expect(again.next).toBe('SIGNED_IN');
    expect(await auth.resolveSession(anon(h), 'portal', again.token)).toMatchObject({
      kind: 'nurse',
    });
    // The password is still checked on a trusted device.
    await expect(
      auth.signIn(anon(h), 'portal', pw(BELLA, 'wrong password'), limits, first.device!.token),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    expect(
      (await h.tables.audit.all()).some(
        (a) =>
          a.action === 'auth.signIn.succeeded' &&
          (a.after as { via?: string } | null)?.via === 'trustedDevice',
      ),
    ).toBe(true);

    // After 30 days the code is needed again.
    h.advance(21 * DAY);
    const expired = await auth.signIn(anon(h), 'portal', pw(BELLA), limits, first.device!.token);
    expect(expired.next).toBe('MFA_VERIFY');
    expect(await auth.resolveSession(anon(h), 'portal', expired.token)).toBeNull();
  });

  it('without "remember", or with another account’s device token, the code is required', async () => {
    const h = await createHarness(undefined, { auth: true });
    const plain = await signInRemembering(h, false);
    expect(plain.device).toBeNull();
    expect(await h.tables.portalTrustedDevices.all()).toHaveLength(0);

    h.advance(MIN);
    const trusted = await signInRemembering(h, true);
    const ben = await auth.signIn(
      anon(h),
      'portal',
      pw('ben.bench@nurse.test'),
      auth.createAuthLimits(),
      trusted.device!.token,
    );
    expect(ben.next).toBe('MFA_VERIFY');
  });

  it('staff can never trust a device', async () => {
    const h = await createHarness(undefined, { auth: true });
    const limits = auth.createAuthLimits();
    const pending = await auth.signIn(anon(h), 'staff', pw('ops.exec@carebridge.test'), limits);
    await expect(
      auth.verifyMfa(anon(h), 'staff', pending.token, code(h), limits, { rememberDevice: true }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
  });

  it('the nurse lists and revokes own devices; another nurse cannot touch them', async () => {
    const h = await createHarness(undefined, { auth: true });
    const { device } = await signInRemembering(h, true);
    const bella = await h.nurse('Bella');
    const list = await auth.listTrustedDevices(bella, device!.token);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ current: true, label: 'test' });
    expect(Object.keys(list[0]!).sort()).toEqual(
      ['createdAt', 'current', 'expiresAt', 'id', 'label', 'lastUsedAt'].sort(),
    );

    await expect(auth.revokeTrustedDevice(await h.nurse('Ben'), list[0]!.id)).rejects.toMatchObject(
      {
        code: 'NOT_FOUND',
      },
    );
    await h.audited(() => auth.revokeTrustedDevice(bella, list[0]!.id));
    expect(await auth.listTrustedDevices(bella, device!.token)).toEqual([]);
    h.advance(MIN);
    const after = await auth.signIn(
      anon(h),
      'portal',
      pw(BELLA),
      auth.createAuthLimits(),
      device!.token,
    );
    expect(after.next).toBe('MFA_VERIFY');
  });

  it('an email change always needs a fresh code, even on a trusted device', async () => {
    const h = await createHarness(undefined, { auth: true });
    await signInRemembering(h, true);
    const bella = await h.nurse('Bella');
    await expect(onboarding.updateMe(bella, { email: 'new@nurse.test' })).rejects.toMatchObject({
      status: 403,
      code: 'MFA_REQUIRED',
    });
    await expect(
      onboarding.updateMe(bella, { email: 'new@nurse.test', mfaCode: '000000' }),
    ).rejects.toMatchObject({ code: 'INVALID_CODE' });
    // The wrong code was recorded (counts towards lockout) even though the call failed.
    const accountId = (await h.nurseByName('Bella'))!.portalAccountId;
    expect((await h.tables.portalAccounts.get(accountId))?.failedLoginCount).toBe(1);
    expect((await h.tables.portalAccounts.get(accountId))?.pendingEmail).toBeNull();

    h.advance(MIN);
    await onboarding.updateMe(bella, { email: 'new@nurse.test', mfaCode: code(h) });
    expect((await h.tables.portalAccounts.get(accountId))?.pendingEmail).toBe('new@nurse.test');
    // The same code cannot be replayed.
    await expect(
      onboarding.updateMe(bella, { email: 'other@nurse.test', mfaCode: code(h) }),
    ).rejects.toMatchObject({ code: 'INVALID_CODE' });
    // Changes that are not the email need no code.
    await expect(onboarding.updateMe(bella, { phone: '+1 555 0100' })).resolves.toBeTruthy();
  });

  it('a password change needs the current password and a fresh code, and ends other sessions and trusted devices', async () => {
    const h = await createHarness(undefined, { auth: true });
    const first = await signInRemembering(h, true);
    h.advance(MIN);
    const other = await signInRemembering(h, false);
    h.advance(MIN);
    const input = { currentPassword: DEV_PASSWORD, newPassword: 'a brand new passphrase' };

    await expect(
      auth.changePassword(anon(h), 'portal', first.session.token, input),
    ).rejects.toMatchObject({ code: 'MFA_REQUIRED' });
    await expect(
      auth.changePassword(anon(h), 'portal', first.session.token, {
        ...input,
        currentPassword: 'not my password',
        code: code(h),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PASSWORD' });
    await expect(
      auth.changePassword(anon(h), 'portal', null, { ...input, code: code(h) }),
    ).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });

    await auth.changePassword(anon(h), 'portal', first.session.token, { ...input, code: code(h) });
    expect(await auth.resolveSession(anon(h), 'portal', first.session.token)).not.toBeNull();
    expect(await auth.resolveSession(anon(h), 'portal', other.session.token)).toBeNull();
    expect((await h.tables.portalTrustedDevices.all()).every((d) => d.revokedAt !== null)).toBe(
      true,
    );
    expect((await h.tables.audit.all()).some((a) => a.action === 'auth.password.changed')).toBe(
      true,
    );

    h.advance(MIN);
    const limits = auth.createAuthLimits();
    await expect(auth.signIn(anon(h), 'portal', pw(BELLA), limits)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    const fresh = await auth.signIn(
      anon(h),
      'portal',
      pw(BELLA, 'a brand new passphrase'),
      limits,
      first.device!.token,
    );
    expect(fresh.next).toBe('MFA_VERIFY');
  }, 30_000);

  it('staff password changes need a fresh code too', async () => {
    const h = await createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'staff', 'ops.exec@carebridge.test');
    h.advance(MIN);
    const input = { currentPassword: DEV_PASSWORD, newPassword: 'a brand new passphrase' };
    await expect(auth.changePassword(anon(h), 'staff', token, input)).rejects.toMatchObject({
      code: 'MFA_REQUIRED',
    });
    await auth.changePassword(anon(h), 'staff', token, { ...input, code: code(h) });
    expect(await auth.resolveSession(anon(h), 'staff', token)).not.toBeNull();
  }, 30_000);
});
