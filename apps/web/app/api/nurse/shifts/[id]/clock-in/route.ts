import { shifts } from '@carebridge/app';
import { clockSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-4.1 / BR-7: geofenced clock-in; 422 with the blocking reasons when refused. */
export const POST = (request: Request, ctx: RouteContext<'/api/nurse/shifts/[id]/clock-in'>) =>
  handle(async () => {
    const service = await nurseContext(request);
    const { position } = await body(request, clockSchema);
    const r = await shifts.clockIn(service, (await ctx.params).id, position);
    return json(r, r.ok ? 200 : 422);
  });
