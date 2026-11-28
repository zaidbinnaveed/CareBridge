import { channel } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-3.4: episodes whose team channel the nurse can open now. */
export const GET = (request: Request) =>
  handle(async () => channel.listMyChannels(await nurseContext(request)));
