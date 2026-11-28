import { UnauthorizedError, auth } from '@carebridge/app';
import { mfaCodeSchema } from '@carebridge/domain/schemas';
import { accountKind, authLimits, maxAgeUntil } from '@/server/auth-routes';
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
 * Step 2: the TOTP code. Replaces the pending session with a new full one.
 * `rememberDevice` (nurse portal only) trusts this device for
 * `auth.trustedDeviceDays` (owner decision 2026-11-28).
 */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/mfa/verify'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const pending = readCookie(request, PENDING_COOKIE[kind]);
    if (!pending) throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
    const { code, rememberDevice } = await body(request, mfaCodeSchema);
    const service = await anonymousContext(request);
    const r = await auth.verifyMfa(service, kind, pending, code, authLimits(), {
      rememberDevice,
    });
    const now = service.now();
    const headers = new Headers({ 'cache-control': 'no-store' });
    headers.append(
      'set-cookie',
      setCookie(
        request,
        SESSION_COOKIE[kind],
        r.session.token,
        maxAgeUntil(r.session.expiresAt, now),
      ),
    );
    headers.append('set-cookie', clearCookie(request, PENDING_COOKIE[kind]));
    if (r.device) {
      headers.append(
        'set-cookie',
        setCookie(request, DEVICE_COOKIE, r.device.token, maxAgeUntil(r.device.expiresAt, now)),
      );
    }
    return json({ ok: true }, 200, headers);
  });
