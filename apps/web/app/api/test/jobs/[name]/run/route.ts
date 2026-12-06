import { z } from 'zod';
import { body, handle } from '@/server/http';
import { getScheduler, testMode } from '@/server/runtime';
import { requireTestMode } from '@/server/test-hooks';

const schema = z.strictObject({
  /** The "now" to run as (time travel). */
  asOf: z.iso.datetime({ offset: true }).optional(),
  params: z.record(z.string(), z.unknown()).default({}),
});

/** AUTOMATED TESTS ONLY: run a job now, as of a chosen time. */
export const POST = (request: Request, ctx: RouteContext<'/api/test/jobs/[name]/run'>) =>
  handle(async () => {
    requireTestMode();
    if (!testMode()) return null;
    const input = await body(request, schema);
    return (await getScheduler()).runNow((await ctx.params).name, {
      ...(input.asOf ? { now: new Date(input.asOf) } : {}),
      params: input.params,
    });
  });
