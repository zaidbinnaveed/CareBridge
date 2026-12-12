import { afterEach, expect, it, vi } from 'vitest';
import {
  exchangeGoogleCode,
  flowSchema,
  googleAuthorization,
  identitySchema,
  newGoogleFlow,
  readGoogleCookie,
  sealGoogleCookie,
} from './google-auth';

const config = {
  clientId: 'test-client',
  clientSecret: 'test-secret',
  redirectUri: 'http://localhost:3000/api/auth/google/callback',
};

afterEach(() => vi.useRealTimers());

it('creates independent state and PKCE challenges and signs cookies by purpose with expiry', () => {
  vi.useFakeTimers();
  const flow = newGoogleFlow('nurse', true);
  const other = newGoogleFlow('nurse', false);
  expect(flow.state).not.toEqual(other.state);
  const url = googleAuthorization(config, flow);
  expect(url.origin).toBe('https://accounts.google.com');
  expect(url.searchParams.get('state')).toBe(flow.state);
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.searchParams.get('code_challenge')).not.toBe(flow.verifier);
  const cookie = sealGoogleCookie(config.clientSecret, 'flow', flow);
  expect(readGoogleCookie(config.clientSecret, 'flow', cookie, flowSchema)).toEqual(flow);
  expect(readGoogleCookie(config.clientSecret, 'signup', cookie, identitySchema)).toBeNull();
  expect(readGoogleCookie('another-key', 'flow', cookie, flowSchema)).toBeNull();
  vi.advanceTimersByTime(600_001);
  expect(readGoogleCookie(config.clientSecret, 'flow', cookie, flowSchema)).toBeNull();
});

it('exchanges the code and validates a verified identity from Google userinfo', async () => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: 'test-access' }))
    .mockResolvedValueOnce(
      Response.json({ sub: 'google-sub', email: 'Test@GMail.com', email_verified: true }),
    );
  expect(await exchangeGoogleCode(config, 'code', 'verifier', fetch)).toEqual({
    email: 'test@gmail.com',
    subject: 'google-sub',
  });
  const body = fetch.mock.calls[0]?.[1]?.body as URLSearchParams;
  expect(body.get('code_verifier')).toBe('verifier');
  expect(body.get('redirect_uri')).toBe(config.redirectUri);
  expect(fetch.mock.calls[1]?.[1]?.headers).toEqual({ authorization: 'Bearer test-access' });
});

it.each([
  { sub: 'id', email: 'unverified@gmail.com', email_verified: false },
  { sub: 'id', email: 'external@example.test', email_verified: true },
  { email: 'missing-sub@gmail.com', email_verified: true },
])('rejects an ineligible Google identity', async (claims) => {
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(Response.json({ access_token: 'test-access' }))
    .mockResolvedValueOnce(Response.json(claims));
  await expect(exchangeGoogleCode(config, 'code', 'verifier', fetch)).rejects.toThrow(
    /could not verify/,
  );
});
