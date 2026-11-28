import { shifts } from '@carebridge/app';
import { geoExceptionReviewSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** N-4.5: the episode's coordinator decides; approval records the clock event. */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/staff/geo-exceptions/[id]/review'>,
) =>
  handle(async () => {
    const service = await staffContext(request);
    const { decision } = await body(request, geoExceptionReviewSchema);
    return shifts.reviewGeoException(service, (await ctx.params).id, decision);
  });
