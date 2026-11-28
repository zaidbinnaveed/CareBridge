import { shifts } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-4.2: tick a checklist item. */
export const POST = (
  request: Request,
  ctx: RouteContext<'/api/nurse/shifts/[id]/checklist/[itemKey]'>,
) =>
  handle(async () => {
    const { id, itemKey } = await ctx.params;
    return shifts.tickChecklistItem(await nurseContext(request), id, itemKey);
  });
