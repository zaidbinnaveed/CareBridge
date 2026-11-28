import { payouts } from '@carebridge/app';
import { localDate, payoutRunSchema } from '@carebridge/domain/schemas';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

export const GET = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const raw = new URL(request.url).searchParams.get('periodContaining');
    return payouts.listStaffPayouts(service, raw ? localDate.parse(raw) : undefined);
  });

/** Prepare (or refresh) the payout run for one Mon-Sun period; hold reasons are stored (BR-12). */
export const POST = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const { periodContaining } = await body(request, payoutRunSchema);
    return payouts.preparePayoutRun(service, periodContaining);
  });
