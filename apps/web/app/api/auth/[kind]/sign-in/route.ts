import { auth } from '@carebridge/app';
import { signInSchema } from '@carebridge/domain/schemas';
import { PENDING_MAX_AGE, accountKind, authLimits, maxAgeUntil } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import {
  DEVICE_COOKIE,
  PENDING_COOKIE,
  SESSION_COOKIE,
  anonymousContext,
  clearCookie,
  readCookie,
  setCookie,
} from '@/server/principal';

/**
 * Step 1: email + password. Grants nothing yet; MFA is mandatory (N-1.1).
 * On a nurse's trusted device (owner decision 2026-11-28) the code step is
 * skipped and a full session is issued straight away; the password never is.
 */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/sign-in'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const service = await anonymousContext(request);
    const input = await body(request, signInSchema);
    const device = kind === 'portal' ? readCookie(request, DEVICE_COOKIE) : null;
    const r = await auth.signIn(service, kind, input, authLimits(), device);
    const headers = new Headers({ 'cache-control': 'no-store' });
    if (r.next === 'SIGNED_IN') {
      headers.append(
        'set-cookie',
        setCookie(request, SESSION_COOKIE[kind], r.token, maxAgeUntil(r.expiresAt, service.now())),
      );
      headers.append('set-cookie', clearCookie(request, PENDING_COOKIE[kind]));
    } else {
      headers.append(
        'set-cookie',
        setCookie(request, PENDING_COOKIE[kind], r.token, PENDING_MAX_AGE),
      );
    }
    return json({ next: r.next }, 200, headers);
  });
