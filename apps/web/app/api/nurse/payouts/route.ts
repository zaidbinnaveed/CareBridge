import { payouts } from '@carebridge/app';
import { handle } from '@/server/http';
import { nurseContext } from '@/server/principal';

/** N-6.1, N-6.2: own payouts with stored, plain-language hold reasons (audited view). */
export const GET = (request: Request) =>
  handle(async () => payouts.listMyPayouts(await nurseContext(request)));
