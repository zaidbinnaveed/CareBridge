import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET as callback } from '@/app/api/auth/google/callback/route';
import { POST as signup } from '@/app/api/auth/google/signup/route';
import { GET as start } from '@/app/api/auth/google/start/route';

const origin = 'http://localhost:3000';
const cookie = (response: Response, name: string) =>
  response.headers
    .getSetCookie()
    .find((value) => value.startsWith(name + '='))
    ?.split(';')[0] ?? '';

beforeEach(() => {
  vi.stubEnv('ALLOW_REAL_PHI', 'false');
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('APP_BASE_URL', origin);
  vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client');
  vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('hands a returning Google user to the existing authenticator step', async () => {
  vi.stubEnv('APP_BASE_URL', 'invalid-url');
  expect(start(new Request(origin + '/api/auth/google/start?portal=nurse')).status).toBe(404);
  vi.stubEnv('APP_BASE_URL', origin);
  vi.stubGlobal(
    'fetch',
    vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ access_token: 'sample-token' }))
      .mockResolvedValueOnce(
        Response.json({
          email: 'bella.bench@nurse.test',
          email_verified: true,
          sub: 'sample-returning-nurse',
          hd: 'nurse.test',
        }),
      ),
  );
  const started = start(new Request(origin + '/api/auth/google/start?portal=nurse'));
  const state = new URL(started.headers.get('location')!).searchParams.get('state');
  const returned = await callback(
    new Request(origin + '/api/auth/google/callback?state=' + state + '&code=sample', {
      headers: { cookie: cookie(started, 'cb_google_flow') },
    }),
  );
  expect(returned.headers.get('location')).toBe(
    origin + '/auth/google?portal=nurse&step=MFA_VERIFY',
  );
  expect(cookie(returned, 'cb_nurse')).toBe('');
  expect(cookie(returned, 'cb_nurse_pending')).toContain('cb_nurse_pending=');
});

it('uses a verified Google signup to issue only a pending CareBridge session', async () => {
  const provider = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: 'sample-token' }))
    .mockResolvedValueOnce(
      Response.json({
        email: 'applicant@gmail.com',
        email_verified: true,
        sub: 'sample-nurse',
      }),
    );
  vi.stubGlobal('fetch', provider);

  expect(
    start(new Request(origin + '/api/auth/google/start?portal=admin&mode=signup')).status,
  ).toBe(404);
  const started = start(new Request(origin + '/api/auth/google/start?portal=nurse&mode=signup'));
  const state = new URL(started.headers.get('location')!).searchParams.get('state');
  const flow = cookie(started, 'cb_google_flow');
  const returnFromProvider = (value: string | null) =>
    callback(
      new Request(origin + '/api/auth/google/callback?state=' + value + '&code=sample', {
        headers: { cookie: flow },
      }),
    );
  const invalid = await returnFromProvider('other-state');
  expect(invalid.headers.get('location')).toContain('step=failed');
  expect(provider).not.toHaveBeenCalled();

  const returned = await returnFromProvider(state);
  expect(returned.headers.get('location')).toBe(origin + '/nurse/sign-up');
  const verified = cookie(returned, 'cb_google_signup');
  expect(verified).toContain('cb_google_signup=');
  const application = {
    legalName: 'Nurse Applicant',
    roleTier: 'RN',
    phone: '+1 555 0104',
  };
  const submit = (data: object, authorization: string) =>
    signup(
      new Request(origin + '/api/auth/google/signup', {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: authorization },
        body: JSON.stringify(data),
      }),
    );
  expect((await submit(application, '')).status).toBe(401);
  expect((await submit({ ...application, email: 'different@example.test' }, verified)).status).toBe(
    400,
  );
  const created = await submit(application, verified);
  expect(created.status).toBe(201);
  expect(await created.json()).toEqual({ next: 'MFA_ENROL' });
  expect(cookie(created, 'cb_nurse')).toBe('');
  expect(cookie(created, 'cb_nurse_pending')).toContain('cb_nurse_pending=');
  expect((await submit(application, verified)).status).toBe(409);
});
