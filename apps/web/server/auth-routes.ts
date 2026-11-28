/** Shared pieces of the /api/auth/* handlers. */
import {
  NotFoundError,
  createAuthLimits,
  type AccountKind,
  type AuthLimits,
} from '@carebridge/app';
import { testMode } from './runtime';

const globalForLimits = globalThis as unknown as { __carebridgeAuthLimits?: AuthLimits };

/** One set of sign-in rate limits for the whole process. */
export function authLimits(): AuthLimits {
  // The e2e suite signs in many times from 127.0.0.1; only test mode may raise the IP limit.
  const perIp = testMode() ? Number(process.env.CAREBRIDGE_AUTH_PER_IP_LIMIT ?? '') : NaN;
  globalForLimits.__carebridgeAuthLimits ??= createAuthLimits(
    Number.isInteger(perIp) && perIp > 0 ? { perIp } : {},
  );
  return globalForLimits.__carebridgeAuthLimits;
}

/** URL segment -> account kind: /api/auth/nurse/... and /api/auth/staff/... */
export function accountKind(segment: string): AccountKind {
  if (segment === 'nurse') return 'portal';
  if (segment === 'staff') return 'staff';
  throw new NotFoundError();
}

/** Pending (password accepted, MFA not yet) cookies last 10 minutes. */
export const PENDING_MAX_AGE = 10 * 60;
/** The server enforces idle and absolute expiry; the cookie just never outlives 12 h. */
export const SESSION_MAX_AGE = 12 * 60 * 60;
