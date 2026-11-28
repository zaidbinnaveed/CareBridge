import { UnauthorizedError, auth } from '@carebridge/app';
import { accountKind } from '@/server/auth-routes';
import { handle } from '@/server/http';
import { PENDING_COOKIE, anonymousContext, readCookie } from '@/server/principal';

/** First sign-in only: the TOTP secret for the authenticator app (shown once). */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/mfa/enrol'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const token = readCookie(request, PENDING_COOKIE[kind]);
    if (!token) throw new UnauthorizedError('sign in again', 'SESSION_EXPIRED');
    return auth.startMfaEnrolment(await anonymousContext(request), kind, token);
  });
