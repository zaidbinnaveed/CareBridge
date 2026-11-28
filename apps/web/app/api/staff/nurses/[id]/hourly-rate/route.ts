import { payouts } from '@carebridge/app';
import { z } from 'zod';
import { body, handle } from '@/server/http';
import { staffContext } from '@/server/principal';

const schema = z.strictObject({ hourlyRateCents: z.number().int().positive().max(1_000_000) });

/** Contractor pay basis (Clinical Exec / Ops Exec). */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/nurses/[id]/hourly-rate'>) =>
  handle(async () => {
    const service = await staffContext(request);
    const { hourlyRateCents } = await body(request, schema);
    return payouts.setHourlyRate(service, (await ctx.params).id, hourlyRateCents);
  });
