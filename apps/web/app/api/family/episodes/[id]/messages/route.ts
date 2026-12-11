import { channel } from '@carebridge/app';
import { channelMessageSchema, familyEpisodeId } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { familyContext } from '@/server/principal';

type MessagesRoute = RouteContext<'/api/family/episodes/[id]/messages'>;

export const GET = (request: Request, route: MessagesRoute) =>
  handle(async () =>
    channel.getFamilyMessages(
      await familyContext(request),
      familyEpisodeId.parse((await route.params).id),
    ),
  );

export const POST = (request: Request, route: MessagesRoute) =>
  handle(async () =>
    channel.postFamilyMessage(
      await familyContext(request),
      familyEpisodeId.parse((await route.params).id),
      await body(request, channelMessageSchema),
    ),
  );
