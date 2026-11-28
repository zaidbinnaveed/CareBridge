import { shifts } from '@carebridge/app';
import { clockSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-4.2 to N-4.4 / BR-7, BR-8; 422 with the blocking reasons when refused. */
export const POST = (request: Request, ctx: RouteContext<'/api/nurse/shifts/[id]/clock-out'>) =>
  handle(async () => {
    const service = await nurseContext(request);
    const { position } = await body(request, clockSchema);
    const r = await shifts.clockOut(service, (await ctx.params).id, position);
    return json(r, r.ok ? 200 : 422);
  });
