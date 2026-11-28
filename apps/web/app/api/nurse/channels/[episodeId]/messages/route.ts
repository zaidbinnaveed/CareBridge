import { channel } from '@carebridge/app';
import { channelMessageSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { nurseContext } from '@/server/principal';

type Ctx = RouteContext<'/api/nurse/channels/[episodeId]/messages'>;

/** N-3.4 / BR-15: only while holding a current assignment on the episode. */
export const GET = (request: Request, ctx: Ctx) =>
  handle(async () =>
    channel.getMyChannel(await nurseContext(request), (await ctx.params).episodeId),
  );

/** N-3.5: operational notes; clinical keywords answer 409 CLINICAL_KEYWORD_WARNING until acknowledged. */
export const POST = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const service = await nurseContext(request);
    const input = await body(request, channelMessageSchema);
    return json(await channel.postToMyChannel(service, (await ctx.params).episodeId, input), 201);
  });
