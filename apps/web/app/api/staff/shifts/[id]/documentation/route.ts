import { timesheets } from '@carebridge/app';
import { documentationFlagSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Phase 1 only: toggle the FAKE clinical record system's documentation-complete flag (BR-11). */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/shifts/[id]/documentation'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const { complete } = await body(request, documentationFlagSchema);
    return timesheets.setFakeDocumentationFlag(service, (await ctx.params).id, complete);
  });
