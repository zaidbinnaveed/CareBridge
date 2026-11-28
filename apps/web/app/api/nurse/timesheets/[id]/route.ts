import { timesheets } from '@carebridge/app';
import { updateTimesheetSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

type Ctx = RouteContext<'/api/nurse/timesheets/[id]'>;

export const GET = (request: Request, ctx: Ctx) =>
  handle(async () => timesheets.getMyTimesheet(await nurseContext(request), (await ctx.params).id));

/** N-5.4: edit while Draft or returned as Exception; locked after the first approval. */
export const PATCH = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const service = await nurseContext(request);
    const input = await body(request, updateTimesheetSchema);
    return timesheets.updateMyTimesheet(service, (await ctx.params).id, input);
  });
