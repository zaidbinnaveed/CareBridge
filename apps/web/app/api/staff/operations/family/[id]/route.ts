import { family } from '@carebridge/app';
import { familyEpisodeId, familyStaffCommand } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (request: Request, route: RouteContext<'/api/staff/operations/family/[id]'>) =>
  handle(async () =>
    family.staffExecute(
      await staffContext(request),
      familyEpisodeId.parse((await route.params).id),
      await body(request, familyStaffCommand),
    ),
  );
