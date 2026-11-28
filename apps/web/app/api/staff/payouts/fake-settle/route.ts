import { payouts } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Phase 1 only: the FAKE payout rail settles every submitted payment. */
export const POST = (request: Request) =>
  handle(async () => payouts.settleFakePayoutRail(await staffContext(request)));
