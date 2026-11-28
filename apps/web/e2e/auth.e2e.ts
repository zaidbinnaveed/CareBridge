import { expect, test } from '@playwright/test';
import { DEV_SEED_PASSWORD, DEV_SEED_TOTP_SECRET } from '../server/dev-credentials';
import { totp } from './support/totp';
import { E2E_PASSWORD, enrolMfa, newApplicant } from './support/world';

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

test('N-1.1 owner decision: a trusted device skips the code, never the password; email and password changes need a fresh code', async ({
  request,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newApplicant(info);
  const secret = await enrolMfa(info, nurse.email);

  // Sign in with the code and "remember this device".
  const signIn = await request.post('/api/auth/nurse/sign-in', {
    data: { email: nurse.email, password: E2E_PASSWORD },
  });
  expect(await signIn.json()).toEqual({ next: 'MFA_VERIFY' });
  const verify = await request.post('/api/auth/nurse/mfa/verify', {
    data: { code: totp(secret), rememberDevice: true },
  });
  expect(verify.status()).toBe(200);
  const cookies = verify.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie');
  const device = cookies.find((c) => c.value.startsWith('cb_nurse_device='))?.value ?? '';
  expect(device).toMatch(/HttpOnly/);
  const maxAge = Number(/Max-Age=(\d+)/.exec(device)?.[1]);
  expect(maxAge).toBeGreaterThan(29 * 86_400);
  expect(maxAge).toBeLessThanOrEqual(30 * 86_400);
  const session = cookies.find((c) => c.value.startsWith('cb_nurse='))?.value ?? '';
  // Nurse sessions last longer than a 16-hour shift (cookie bounded by the server's expiry).
  expect(Number(/Max-Age=(\d+)/.exec(session)?.[1])).toBeGreaterThan(16 * 3600);

  const devices = await (await request.get('/api/nurse/devices')).json();
  expect(devices).toHaveLength(1);
  expect(devices[0]).toMatchObject({ current: true });

  // Sign out, then sign in again on the same device: the password is enough.
  await request.post('/api/auth/nurse/sign-out');
  expect(
    (
      await request.post('/api/auth/nurse/sign-in', {
        data: { email: nurse.email, password: 'not the password' },
      })
    ).status(),
  ).toBe(401);
  const again = await request.post('/api/auth/nurse/sign-in', {
    data: { email: nurse.email, password: E2E_PASSWORD },
  });
  expect(await again.json()).toEqual({ next: 'SIGNED_IN' });
  expect((await request.get('/api/nurse/me')).status()).toBe(200);

  // Changing the email needs a fresh code, even on this trusted device.
  const noCode = await request.patch('/api/nurse/me', { data: { email: `x.${nurse.email}` } });
  expect(noCode.status()).toBe(403);
  expect((await noCode.json()).error.code).toBe('MFA_REQUIRED');
  // ...and so does the password (a code for the next step: codes are single use).
  const nextCode = totp(secret, new Date(Date.now() + 30_000));
  const pw = await request.post('/api/auth/nurse/password', {
    data: { currentPassword: E2E_PASSWORD, newPassword: 'another e2e passphrase', code: nextCode },
  });
  expect(pw.status()).toBe(200);
  // The password change forgot every trusted device.
  expect(await (await request.get('/api/nurse/devices')).json()).toEqual([]);
});
