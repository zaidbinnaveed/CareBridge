/**
 * Who is calling: resolves the staff or nurse session cookie through the
 * auth service. Staff and nurse sessions use separate cookies and separate
 * tables, so one can never stand in for the other.
 *
 * Cookies are httpOnly, SameSite=Lax, Secure in production (or over https),
 * and carry an opaque random token; the server stores only its hash.
 * Every write must also come from our own origin (defence in depth on top of
 * SameSite).
 */
import {
  ForbiddenError,
  UnauthorizedError,
  auth,
  contextFor,
  type AccountKind,
  type Principal,
  type ServiceContext,
} from '@carebridge/app';
import { requestMeta } from './http';
import { getApp, isProduction, testMode } from './runtime';

export const SESSION_COOKIE: Record<AccountKind, string> = {
  staff: 'cb_staff',
  portal: 'cb_nurse',
  family: 'cb_family',
  partner: 'cb_partner',
};
/**
 * Nurse portal only (owner decision 2026-11-28): marks a trusted device on
 * which MFA is remembered. Opaque token; only its hash is stored.
 */
export const DEVICE_COOKIE = 'cb_nurse_device';
export const PENDING_COOKIE: Record<AccountKind, string> = {
  staff: 'cb_staff_pending',
  portal: 'cb_nurse_pending',
  family: 'cb_family_pending',
  partner: 'cb_partner_pending',
};

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function setCookie(request: Request, name: string, value: string, maxAgeSeconds: number) {
  const secure = isProduction || new URL(request.url).protocol === 'https:';
  return [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

export const clearCookie = (request: Request, name: string) => setCookie(request, name, '', 0);

/** Test mode only: the request may carry its own "now" (time-travel e2e tests). */
function clockOverride(request: Request): { now?: () => Date } {
  const raw = testMode() ? request.headers.get('x-carebridge-test-now') : null;
  if (!raw) return {};
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? {} : { now: () => at };
}

/** Writes must come from our own origin (browsers send Origin on POST/PATCH/DELETE). */
function assertSameOrigin(request: Request) {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const origin = request.headers.get('origin');
  if (!origin) return;
  const host =
    request.headers.get('x-forwarded-host') ??
    request.headers.get('host') ??
    new URL(request.url).host;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ForbiddenError('cross-origin request refused');
  }
  if (originHost !== host) throw new ForbiddenError('cross-origin request refused');
}

export async function context(request: Request, principal: Principal): Promise<ServiceContext> {
  assertSameOrigin(request);
  // Sessions, sign-in steps and other anonymous calls always use the real clock;
  // only work done by a signed-in principal may be time-travelled (test mode).
  const override = principal.kind === 'anonymous' ? {} : clockOverride(request);
  return contextFor((await getApp()).deps, principal, requestMeta(request), override);
}

export async function anonymousContext(request: Request): Promise<ServiceContext> {
  return context(request, { kind: 'anonymous' });
}

export async function principalFor(request: Request, kind: AccountKind): Promise<Principal | null> {
  const ctx = await anonymousContext(request);
  return auth.resolveSession(ctx, kind, readCookie(request, SESSION_COOKIE[kind]));
}

export async function nurseContext(request: Request): Promise<ServiceContext> {
  const p = await principalFor(request, 'portal');
  if (!p || p.kind !== 'nurse') throw new UnauthorizedError('nurse sign-in required');
  return context(request, p);
}

export async function staffContext(request: Request): Promise<ServiceContext> {
  const p = await principalFor(request, 'staff');
  if (!p || p.kind !== 'staff') throw new UnauthorizedError('staff sign-in required');
  return context(request, p);
}

export async function familyContext(request: Request): Promise<ServiceContext> {
  const p = await principalFor(request, 'family');
  if (!p || p.kind !== 'family') throw new UnauthorizedError('family sign-in required');
  return context(request, p);
}

export async function partnerContext(request: Request): Promise<ServiceContext> {
  const p = await principalFor(request, 'partner');
  if (!p || p.kind !== 'partner') throw new UnauthorizedError('Partner sign-in required');
  return context(request, p);
}

/** Server components: the signed-in nurse / staff member, or null. */
export async function sessionFromCookies(
  cookieValue: string | undefined,
  kind: AccountKind,
): Promise<Principal | null> {
  if (!cookieValue) return null;
  const ctx = contextFor((await getApp()).deps, { kind: 'anonymous' });
  return auth.resolveSession(ctx, kind, cookieValue);
}

export const isTestMode = testMode;
