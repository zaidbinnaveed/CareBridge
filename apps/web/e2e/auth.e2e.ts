import { expect, test } from '@playwright/test';
import { DEV_SEED_PASSWORD, DEV_SEED_TOTP_SECRET } from '../server/dev-credentials';
import { totp } from './support/totp';

// N-1.1 over HTTP: password + mandatory TOTP MFA, separate staff and nurse sessions.

test('N-1.1 a seeded nurse signs in with password and TOTP; the pending step grants nothing', async ({
  request,
}, info) => {
  // One seeded nurse per project: the same TOTP code is (rightly) never accepted twice.
  const [email, name] =
    info.project.name === 'mobile'
      ? ['ben.bench@nurse.test', 'Ben']
      : ['bella.bench@nurse.test', 'Bella'];
  const signIn = await request.post('/api/auth/nurse/sign-in', {
    data: { email, password: DEV_SEED_PASSWORD },
  });
  expect(signIn.status()).toBe(200);
  expect(await signIn.json()).toEqual({ next: 'MFA_VERIFY' });
  expect(signIn.headers()['set-cookie']).toMatch(/cb_nurse_pending=.*HttpOnly.*SameSite=Lax/);
  expect((await request.get('/api/nurse/me')).status()).toBe(401);

  const mfa = await request.post('/api/auth/nurse/mfa/verify', {
    data: { code: totp(DEV_SEED_TOTP_SECRET) },
  });
  expect(mfa.status()).toBe(200);
  const me = await request.get('/api/nurse/me');
  expect(me.status()).toBe(200);
  expect(await me.json()).toMatchObject({ displayName: name, stage: 'BENCH_APPROVED' });
  // The nurse session is not a staff session.
  expect((await request.get('/api/staff/nurses')).status()).toBe(401);

  await request.post('/api/auth/nurse/sign-out');
  expect((await request.get('/api/nurse/me')).status()).toBe(401);
});

test('N-1.1 acceptance 1: a new applicant signs up, verifies the email and enrols MFA', async ({
  request,
}) => {
  const email = `applicant.${Date.now()}@nurse.test`;
  const password = 'a long e2e passphrase';
  const signUp = await request.post('/api/auth/sign-up', {
    data: {
      legalName: 'Eve Applicant',
      displayName: 'Eve',
      email,
      phone: '+1 555 0142',
      roleTier: 'RN',
      password,
      emailConsent: true,
    },
  });
  expect(signUp.status()).toBe(202);
  const early = await request.post('/api/auth/nurse/sign-in', { data: { email, password } });
  expect((await early.json()).error.code).toBe('EMAIL_NOT_VERIFIED');

  const outbox = await (
    await request.get(`/api/test/outbox?to=${encodeURIComponent(email)}`)
  ).json();
  const token = /token=([\w-]+)/.exec(outbox[0].text)?.[1];
  expect((await request.post('/api/auth/verify-email', { data: { token } })).status()).toBe(200);

  const signIn = await request.post('/api/auth/nurse/sign-in', { data: { email, password } });
  expect(await signIn.json()).toEqual({ next: 'MFA_ENROL' });
  const enrol = await (await request.post('/api/auth/nurse/mfa/enrol')).json();
  expect(enrol.otpauthUri).toContain('otpauth://totp/');
  expect(
    (
      await request.post('/api/auth/nurse/mfa/verify', { data: { code: totp(enrol.secret) } })
    ).status(),
  ).toBe(200);
  expect(await (await request.get('/api/nurse/me')).json()).toMatchObject({
    displayName: 'Eve',
    stage: 'APPLIED',
  });
});
