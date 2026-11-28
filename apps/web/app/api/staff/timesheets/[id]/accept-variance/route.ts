import { timesheets } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** BR-9: the Care Coordinator accepts a variance Exception. */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/staff/timesheets/[id]/accept-variance'>,
) =>
  handle(async () =>
    timesheets.acceptTimesheetVariance(await staffContext(request), (await ctx.params).id),
  );
