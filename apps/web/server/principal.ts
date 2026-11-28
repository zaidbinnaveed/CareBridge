/**
 * Who is calling. Stage 1: a DEVELOPMENT-ONLY fake session (cookie
 * `cb_dev_principal=nurse:<id>` or `staff:<id>`), enabled only when
 * CAREBRIDGE_DEV_FAKE_SESSION=1 outside production. Stage 2 replaces it with
 * real staff and portal sessions.
 */
import {
  UnauthorizedError,
  contextFor,
  nursePrincipal,
  staffPrincipal,
  type Principal,
  type ServiceContext,
} from '@carebridge/app';
import { requestMeta } from './http';
import { getApp, isProduction, testMode } from './runtime';

const DEV_COOKIE = 'cb_dev_principal';

function cookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie') ?? '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

async function devPrincipal(request: Request): Promise<Principal | null> {
  if (isProduction || process.env.CAREBRIDGE_DEV_FAKE_SESSION !== '1') return null;
  const value = cookie(request, DEV_COOKIE);
  if (!value) return null;
  const [kind, id] = value.split(':');
  const { repos } = getApp().deps;
  if (kind === 'nurse' && id) {
    const account = id.includes('@') ? await repos.portalAccounts.findByEmail(id) : null;
    const n = account
      ? await repos.nurses.findByPortalAccountId(account.id)
      : await repos.nurses.get(id);
    return n ? nursePrincipal(n.id, n.portalAccountId) : null;
  }
  if (kind === 'staff' && id) {
    const s = id.includes('@')
      ? await repos.staffUsers.findByEmail(id)
      : await repos.staffUsers.get(id);
    return s ? staffPrincipal(s.id, s.roles) : null;
  }
  return null;
}

/** Test mode only: the request may carry its own "now" (time-travel e2e tests). */
function clockOverride(request: Request): { now?: () => Date } {
  const raw = testMode() ? request.headers.get('x-carebridge-test-now') : null;
  if (!raw) return {};
  const at = new Date(raw);
  return Number.isNaN(at.getTime()) ? {} : { now: () => at };
}

export async function context(request: Request, principal: Principal): Promise<ServiceContext> {
  return contextFor(getApp().deps, principal, requestMeta(request), clockOverride(request));
}

export async function nurseContext(request: Request): Promise<ServiceContext> {
  const p = await devPrincipal(request);
  if (!p || p.kind !== 'nurse') throw new UnauthorizedError('nurse sign-in required');
  return context(request, p);
}

export async function staffContext(request: Request): Promise<ServiceContext> {
  const p = await devPrincipal(request);
  if (!p || p.kind !== 'staff') throw new UnauthorizedError('staff sign-in required');
  return context(request, p);
}

export async function anonymousContext(request: Request): Promise<ServiceContext> {
  return context(request, { kind: 'anonymous' });
}
