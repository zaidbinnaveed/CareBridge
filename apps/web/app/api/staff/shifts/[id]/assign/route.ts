import { shifts } from '@carebridge/app';
import { assignShiftSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** BR-1 blocks; BR-13 fatigue answers 409 FATIGUE_WARNING until acknowledged. */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/shifts/[id]/assign'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, assignShiftSchema);
    return shifts.assignShift(service, (await ctx.params).id, input);
  });
