import { staffNurses } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request, ctx: RouteContext<'/api/staff/nurses/[id]'>) =>
  handle(async () =>
    staffNurses.getNurseForStaff(await staffContext(request), (await ctx.params).id),
  );
