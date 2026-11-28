import { channel } from '@carebridge/app';
import { staffChannelMessageSchema } from '@carebridge/domain/schemas';
import { body, handle, json } from '@/server/http';
import { staffContext } from '@/server/principal';

type Ctx = RouteContext<'/api/staff/channels/[episodeId]/messages'>;

export const GET = (request: Request, ctx: Ctx) =>
  handle(async () =>
    channel.getStaffChannel(await staffContext(request), (await ctx.params).episodeId),
  );

export const POST = (request: Request, ctx: Ctx) =>
  handle(async () => {
    const service = await staffContext(request);
    const input = await body(request, staffChannelMessageSchema);
    return json(
      await channel.postToStaffChannel(service, (await ctx.params).episodeId, input),
      201,
    );
  });
