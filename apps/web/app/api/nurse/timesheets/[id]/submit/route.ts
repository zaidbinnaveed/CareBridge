import { timesheets } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-5.1 + BR-9 (variance beyond tolerance goes to Exception). */
export const POST = (request: Request, ctx: RouteContext<'/api/nurse/timesheets/[id]/submit'>) =>
  handle(async () =>
    timesheets.submitMyTimesheet(await nurseContext(request), (await ctx.params).id),
  );
