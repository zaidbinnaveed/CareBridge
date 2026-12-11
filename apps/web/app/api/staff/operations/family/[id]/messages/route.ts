import { channel } from '@carebridge/app';
import { channelMessageSchema, familyEpisodeId } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const POST = (
  request: Request,
  route: RouteContext<'/api/staff/operations/family/[id]/messages'>,
) =>
  handle(async () =>
    channel.postFamilyMessage(
      await staffContext(request),
      familyEpisodeId.parse((await route.params).id),
      await body(request, channelMessageSchema),
    ),
  );
