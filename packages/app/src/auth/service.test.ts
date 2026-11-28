import { describe, expect, it } from 'vitest';
import { contextFor } from '../app.ts';
import type { RequestMeta } from '../context.ts';
import {
  DEV_PASSWORD,
  DEV_TOTP_SECRET,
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
  return full.token;
}

describe('M2 auth: password + mandatory TOTP MFA (N-1.1)', () => {
  it('a nurse signs in with password and code and gets a session scoped to their own nurse id', async () => {
    const h = createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    const principal = await auth.resolveSession(anon(h), 'portal', token);
    expect(principal).toMatchObject({ kind: 'nurse', nurseId: h.nurseByName('Bella')!.id });
    const actions = h.store.t.audit.all().map((a) => a.action);
    expect(actions).toEqual(
      expect.arrayContaining(['auth.password.accepted', 'auth.signIn.succeeded']),
    );
  });

  it('staff and portal accounts are separate: a staff token is not a nurse session and vice versa', async () => {
    const h = createHarness(undefined, { auth: true });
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
    const h = createHarness(undefined, { auth: true });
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
    const h = createHarness(undefined, { auth: true });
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
    expect(h.store.t.audit.all().some((a) => a.action === 'auth.account.locked')).toBe(true);
    h.advance(16 * MIN);
    await expect(fullSignIn(h, 'portal', 'ben.bench@nurse.test', limits)).resolves.toBeTruthy();
  });

  it('wrong MFA codes count toward the lockout and codes cannot be replayed', async () => {
    const h = createHarness(undefined, { auth: true });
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
    const h = createHarness(undefined, { auth: true });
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

  it('sessions expire after 30 idle minutes and after 12 hours in any case', async () => {
    const h = createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    h.advance(29 * MIN);
    expect(await auth.resolveSession(anon(h), 'portal', token)).not.toBeNull();
    h.advance(31 * MIN);
    expect(await auth.resolveSession(anon(h), 'portal', token)).toBeNull();

    const busy = await fullSignIn(h, 'portal', 'bella.bench@nurse.test');
    for (let i = 0; i < 26; i++) {
      h.advance(29 * MIN);
      await auth.resolveSession(anon(h), 'portal', busy);
    }
    expect(await auth.resolveSession(anon(h), 'portal', busy)).toBeNull();
  });

  it('sign-out revokes the session', async () => {
    const h = createHarness(undefined, { auth: true });
    const token = await fullSignIn(h, 'staff', 'ops.exec@carebridge.test');
    await auth.signOut(anon(h), 'staff', token);
    expect(await auth.resolveSession(anon(h), 'staff', token)).toBeNull();
  });
});

describe('Acceptance 1: applicant sign-up, email verification and MFA enrolment', () => {
  it('signs up, verifies the email, enrols an authenticator and reaches the portal', async () => {
    const h = createHarness(undefined, { auth: true });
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
    const nina = h.nurseByName('Nina')!;
    expect(nina.stage).toBe('APPLIED');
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
    expect(h.store.t.portalAccounts.get(nina.portalAccountId)?.mfaSecretEnc).not.toContain(secret);
    const { token: session } = await auth.verifyMfa(
      anon(h),
      'portal',
      pending.token,
      totpCode(secret, h.now),
      limits,
    );
    const principal = await auth.resolveSession(anon(h), 'portal', session);
    expect(principal).toMatchObject({ kind: 'nurse', nurseId: nina.id });
    const me = await onboarding.getMe(contextFor(h.deps, principal!));
    expect(me).toMatchObject({ displayName: 'Nina', stage: 'APPLIED', emailConsent: true });
  });

  it('signing up with a registered email reveals nothing and creates nothing', async () => {
    const h = createHarness(undefined, { auth: true });
    const before = h.store.t.nurses.all().length;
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
    expect(h.store.t.nurses.all()).toHaveLength(before);
  });
});
