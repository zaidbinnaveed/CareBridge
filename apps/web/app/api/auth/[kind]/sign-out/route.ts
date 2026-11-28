import { auth } from '@carebridge/app';
import { accountKind } from '@/server/auth-routes';
import { handle, json } from '@/server/http';
import { SESSION_COOKIE, anonymousContext, clearCookie, readCookie } from '@/server/principal';

export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/sign-out'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    await auth.signOut(
      await anonymousContext(request),
      kind,
      readCookie(request, SESSION_COOKIE[kind]),
    );
    return json({ ok: true }, 200, { 'set-cookie': clearCookie(request, SESSION_COOKIE[kind]) });
  });
