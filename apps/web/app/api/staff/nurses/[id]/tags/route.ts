import { staffNurses } from '@carebridge/app';
import { nurseTagsSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (request: Request, ctx: RouteContext<'/api/staff/nurses/[id]/tags'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const { id } = await ctx.params;
    return staffNurses.updateNurseTags(service, id, await body(request, nurseTagsSchema));
  });
