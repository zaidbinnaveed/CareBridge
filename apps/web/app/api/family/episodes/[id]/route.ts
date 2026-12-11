import { family, NotFoundError } from '@carebridge/app';
import { familyCommand, familyEpisodeId } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { familyContext } from '@/server/principal';
import { isProduction } from '@/server/runtime';

type EpisodeRoute = RouteContext<'/api/family/episodes/[id]'>;

export const GET = (request: Request, route: EpisodeRoute) =>
  handle(async () =>
    family.getEngagement(
      await familyContext(request),
      familyEpisodeId.parse((await route.params).id),
    ),
  );

export const POST = (request: Request, route: EpisodeRoute) =>
  handle(async () => {
    const ctx = await familyContext(request);
    const id = familyEpisodeId.parse((await route.params).id);
    const input = await body(request, familyCommand);
    if (input.action === 'deposit' && isProduction) throw new NotFoundError();
    return family.execute(ctx, id, input);
  });
