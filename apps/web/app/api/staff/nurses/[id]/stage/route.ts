import { staffNurses } from '@carebridge/app';
import { nurseStageActionSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Force Bench Hold / Inactive, lift a hold, reactivate (executives). */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/nurses/[id]/stage'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, nurseStageActionSchema);
    return staffNurses.nurseStageAction(service, (await ctx.params).id, input);
  });
