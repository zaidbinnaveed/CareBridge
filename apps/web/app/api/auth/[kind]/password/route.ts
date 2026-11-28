import { auth } from '@carebridge/app';
import { changePasswordSchema } from '@carebridge/domain/schemas';
import { accountKind } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  anonymousContext,
  clearCookie,
  readCookie,
} from '@/server/principal';

/**
 * Change the signed-in user's password (owner decision 2026-11-28): needs the
 * current password AND a fresh MFA code; ends every other session and, on the
 * nurse portal, every trusted device (this one included).
 */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/password'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const input = await body(request, changePasswordSchema);
    await auth.changePassword(
      await anonymousContext(request),
      kind,
      readCookie(request, SESSION_COOKIE[kind]),
      input,
    );
    const headers = new Headers({ 'cache-control': 'no-store' });
    if (kind === 'portal') headers.append('set-cookie', clearCookie(request, DEVICE_COOKIE));
    return json({ ok: true }, 200, headers);
  });
