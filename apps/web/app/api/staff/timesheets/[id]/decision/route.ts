import { timesheets } from '@carebridge/app';
import { approvalDecisionSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** BR-10: one approval step (Clinical Exec / Ops Exec, then Care Coordinator final sign-off). */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/timesheets/[id]/decision'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, approvalDecisionSchema);
    return timesheets.decideTimesheet(service, (await ctx.params).id, input);
  });
