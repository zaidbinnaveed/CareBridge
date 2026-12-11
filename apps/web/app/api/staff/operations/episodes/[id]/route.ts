import { operations } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request, ctx: RouteContext<'/api/staff/operations/episodes/[id]'>) =>
  handle(async () => operations.getEpisode(await staffContext(request), (await ctx.params).id));
