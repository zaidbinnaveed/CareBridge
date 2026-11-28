import { shifts } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Seeded episodes, operational profile only. */
export const GET = (request: Request) =>
  handle(async () => shifts.listEpisodes(await staffContext(request)));
