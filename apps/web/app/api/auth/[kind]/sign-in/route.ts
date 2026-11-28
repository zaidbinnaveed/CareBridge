import { auth } from '@carebridge/app';
import { signInSchema } from '@carebridge/domain/schemas';
import { PENDING_MAX_AGE, accountKind, authLimits } from '@/server/auth-routes';
import { body, handle, json } from '@/server/http';
import { PENDING_COOKIE, anonymousContext, setCookie } from '@/server/principal';

/** Step 1: email + password. Grants nothing yet; MFA is mandatory (N-1.1). */
export const POST = (request: Request, ctx: RouteContext<'/api/auth/[kind]/sign-in'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const service = await anonymousContext(request);
    const input = await body(request, signInSchema);
    const r = await auth.signIn(service, kind, input, authLimits());
    return json({ next: r.next }, 200, {
      'set-cookie': setCookie(request, PENDING_COOKIE[kind], r.token, PENDING_MAX_AGE),
    });
  });
