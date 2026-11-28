import { shifts } from '@carebridge/app';
import { createShiftSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => {
    const episodeId = new URL(request.url).searchParams.get('episodeId');
    return shifts.listStaffShifts(await staffContext(request), episodeId ? { episodeId } : {});
  });

/** Create a shift on an Active episode (BR-6 enforced by the domain rule). */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, createShiftSchema);
    return json(await shifts.createShift(service, input), 201);
  });
