import { tasks } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (request: Request, ctx: RouteContext<'/api/staff/tasks/[id]/complete'>) =>
  handle(async () => tasks.completeTask(await staffContext(request), (await ctx.params).id));
