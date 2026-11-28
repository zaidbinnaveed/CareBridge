import { shifts } from '@carebridge/app';
import { geoExceptionRequestSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-4.5: request a geolocation exception (pending; creates a coordinator Task). */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/nurse/shifts/[id]/geo-exceptions'>,
) =>
  handle(async () => {
    const service = await nurseContext(request);
    const input = await body(request, geoExceptionRequestSchema);
    return json(await shifts.requestGeoException(service, (await ctx.params).id, input), 201);
  });
