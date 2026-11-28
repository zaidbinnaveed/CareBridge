import { UnauthorizedError, auth } from '@carebridge/app';
import { mfaCodeSchema } from '@carebridge/domain/schemas';
import { SESSION_MAX_AGE, accountKind, authLimits } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import {
  PENDING_COOKIE,
  SESSION_COOKIE,
  anonymousContext,
  clearCookie,
  readCookie,
  setCookie,
} from '@/server/principal';

/** Step 2: the TOTP code. Replaces the pending session with a new full one. */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/mfa/verify'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const pending = readCookie(request, PENDING_COOKIE[kind]);
    if (!pending) throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
    const { code } = await body(request, mfaCodeSchema);
    const r = await auth.verifyMfa(
      await anonymousContext(request),
      kind,
      pending,
      code,
      authLimits(),
    );
    const headers = new Headers({ 'cache-control': 'no-store' });
    headers.append(
      'set-cookie',
      setCookie(request, SESSION_COOKIE[kind], r.token, SESSION_MAX_AGE),
    );
    headers.append('set-cookie', clearCookie(request, PENDING_COOKIE[kind]));
    return json({ ok: true }, 200, headers);
  });
