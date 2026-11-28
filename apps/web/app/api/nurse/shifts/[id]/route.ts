import { shifts } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-3.2, N-3.3: shift detail with the operational patient view (address views are audited). */
export const GET = (request: Request, ctx: RouteContext<'/api/nurse/shifts/[id]'>) =>
  handle(async () => shifts.getMyShift(await nurseContext(request), (await ctx.params).id));
