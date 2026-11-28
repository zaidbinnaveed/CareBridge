import { accountKind } from '@/server/auth-routes';
import { handle } from '@/server/http';
import { principalFor } from '@/server/principal';

/** Whether the caller holds a full session of this kind (no personal data). */
export const GET = (request: Request, ctx: RouteContext<'/api/auth/[kind]/session'>) =>
  handle(async () => {
    const kind = accountKind((await ctx.params).kind);
    const p = await principalFor(request, kind);
    return {
      signedIn: p !== null,
      roles: p?.kind === 'staff' ? p.actor.roles : [],
    };
  });
