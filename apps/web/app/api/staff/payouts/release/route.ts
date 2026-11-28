import { payouts } from '@carebridge/app';
import { payoutRunSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Executives send READY payouts to the payout rail. */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const { periodContaining } = await body(request, payoutRunSchema);
    return payouts.releasePayouts(service, periodContaining);
  });
