import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { UnauthorizedError, type AccountKind } from '@carebridge/app';
import { email } from '@carebridge/domain/schemas';
import { z } from 'zod';
import { appBaseUrl } from './runtime';

export const GOOGLE_FLOW = 'cb_google_flow';
export const GOOGLE_SIGNUP = 'cb_google_signup';
export const GOOGLE_AGE = 600;

export const googlePortals = {
  nurse: 'portal',
  ops: 'staff',
  admin: 'staff',
  family: 'family',
  partner: 'partner',
} as const satisfies Record<string, AccountKind>;

export const portalSchema = z.enum(['nurse', 'ops', 'admin', 'family', 'partner']);
const verifier = z.string().regex(/^[a-zA-Z0-9_-]{43}$/);
export const flowSchema = z.object({
  portal: portalSchema,
  signup: z.boolean(),
  state: verifier,
  verifier,
});
export const identitySchema = z.object({ email, subject: z.string().min(1).max(255) });
const claimsSchema = z.object({
  email,
  sub: z.string().min(1).max(255),
  email_verified: z.literal(true),
  hd: z.string().min(1).optional(),
});

export function googleConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  const url = appBaseUrl();
  if (!clientId || !clientSecret || !URL.canParse(url)) return null;
  const base = new URL(url);
  if (
    base.protocol !== 'https:' &&
    (base.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))
  )
    return null;
  return { clientId, clientSecret, redirectUri: new URL('/api/auth/google/callback', base).href };
}
type GoogleConfig = NonNullable<ReturnType<typeof googleConfig>>;

export function newGoogleFlow(portal: z.infer<typeof portalSchema>, signup: boolean) {
  return {
    portal,
    signup,
    state: randomBytes(32).toString('base64url'),
    verifier: randomBytes(32).toString('base64url'),
  };
}

export function googleAuthorization(config: GoogleConfig, flow: z.infer<typeof flowSchema>) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state: flow.state,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return url;
}

function seal(secret: string, purpose: string, payload: string) {
  return createHmac('sha256', secret)
    .update(purpose + ':' + payload)
    .digest();
}
export function sealGoogleCookie(secret: string, purpose: string, data: unknown) {
  const payload = Buffer.from(
    JSON.stringify({ data, expires: Date.now() + GOOGLE_AGE * 1000 }),
  ).toString('base64url');
  return payload + '.' + seal(secret, purpose, payload).toString('base64url');
}
export function readGoogleCookie<T extends z.ZodType>(
  secret: string,
  purpose: string,
  value: string | null,
  schema: T,
): z.output<T> | null {
  const [payload, mac, extra] = value?.split('.') ?? [];
  if (!payload || !mac || extra !== undefined || value!.length > 4096) return null;
  const digest = Buffer.from(mac, 'base64url');
  const expected = seal(secret, purpose, payload);
  if (digest.length !== expected.length || !timingSafeEqual(digest, expected)) return null;
  try {
    const decoded = z
      .object({ data: z.unknown(), expires: z.number() })
      .parse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
    return decoded.expires > Date.now() ? schema.parse(decoded.data) : null;
  } catch {
    return null;
  }
}

export async function exchangeGoogleCode(
  config: GoogleConfig,
  code: string,
  codeVerifier: string,
  request = fetch,
) {
  const refused = () => new UnauthorizedError('Google could not verify your account.');
  const tokenResponse = await request('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      code,
      redirect_uri: config.redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    }),
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!tokenResponse.ok) throw refused();
  const token = z.object({ access_token: z.string().min(1) }).safeParse(await tokenResponse.json());
  if (!token.success) throw refused();
  const profile = await request('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { authorization: 'Bearer ' + token.data.access_token },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  if (!profile.ok) throw refused();
  const claims = claimsSchema.safeParse(await profile.json());
  if (!claims.success || (!claims.data.hd && !claims.data.email.endsWith('@gmail.com')))
    throw refused();
  return { email: claims.data.email, subject: claims.data.sub };
}
