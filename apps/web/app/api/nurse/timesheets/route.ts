import { timesheets } from '@carebridge/app';
import { createTimesheetSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-5.2, N-5.3: own timesheets and history. */
export const GET = (request: Request) =>
  handle(async () => timesheets.listMyTimesheets(await nurseContext(request)));

/** N-5.1: a draft for a completed shift, prefilled from the clock events. */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await nurseContext(request);
    const { shiftId } = await body(request, createTimesheetSchema);
    return json(await timesheets.createMyTimesheet(service, shiftId), 201);
  });
