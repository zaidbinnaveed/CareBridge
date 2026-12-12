/**
 * Session handling for server-rendered pages: the same session cookies and
 * services as the API. Pages read through the services (so whitelisted DTOs
 * and audit entries are identical to the API's); mutations go through /api.
 */
import { contextFor, type Principal, type ServiceContext } from '@carebridge/app';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, sessionFromCookies } from './principal';
import { getApp, testMode } from './runtime';

async function requestMetaFromHeaders() {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for');
  return {
    requestId: h.get('x-request-id'),
    ipAddress: forwarded ? (forwarded.split(',')[0]?.trim() ?? null) : null,
    userAgent: h.get('user-agent'),
  };
}

async function clockOverride(): Promise<{ now?: () => Date }> {
  if (!testMode()) return {};
  const raw = (await headers()).get('x-carebridge-test-now');
  const at = raw ? new Date(raw) : null;
  return at && !Number.isNaN(at.getTime()) ? { now: () => at } : {};
}

async function pageContext(principal: Principal): Promise<ServiceContext> {
  return contextFor(
    (await getApp()).deps,
    principal,
    await requestMetaFromHeaders(),
    await clockOverride(),
  );
}

/** The signed-in nurse's service context, or a redirect to the sign-in screen. */
export async function nursePage(): Promise<ServiceContext> {
  const token = (await cookies()).get(SESSION_COOKIE.portal)?.value;
  const p = await sessionFromCookies(token, 'portal');
  if (!p || p.kind !== 'nurse') redirect('/nurse/sign-in');
  return pageContext(p);
}

export async function staffPage(
  portal: 'ops' | 'admin',
): Promise<ServiceContext & { principal: Extract<Principal, { kind: 'staff' }> }> {
  const token = (await cookies()).get(SESSION_COOKIE.staff)?.value;
  const p = await sessionFromCookies(token, 'staff');
  if (!p || p.kind !== 'staff') redirect(`/${portal}/sign-in`);
  return (await pageContext(p)) as ServiceContext & {
    principal: Extract<Principal, { kind: 'staff' }>;
  };
}

/** Whether a nurse is already signed in (sign-in page skips straight to the portal). */
export async function nurseSignedIn(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE.portal)?.value;
  return (await sessionFromCookies(token, 'portal')) !== null;
}

export async function staffSignedIn(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE.staff)?.value;
  return (await sessionFromCookies(token, 'staff')) !== null;
}

export async function familySession() {
  const token = (await cookies()).get(SESSION_COOKIE.family)?.value;
  const p = await sessionFromCookies(token, 'family');
  return p?.kind === 'family' ? p : null;
}

export async function familyPage(): Promise<ServiceContext> {
  const p = await familySession();
  if (!p) redirect('/family/sign-in');
  return pageContext(p);
}

export async function partnerSession() {
  const token = (await cookies()).get(SESSION_COOKIE.partner)?.value;
  const p = await sessionFromCookies(token, 'partner');
  return p?.kind === 'partner' ? p : null;
}

export async function partnerPage(): Promise<ServiceContext> {
  const p = await partnerSession();
  if (!p) redirect('/partner/sign-in');
  return pageContext(p);
}
