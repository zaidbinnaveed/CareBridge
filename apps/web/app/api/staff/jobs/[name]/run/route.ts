import { jobs } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';
import { getScheduler } from '@/server/runtime';

/** Run a job now (it runs as SYSTEM; the request itself is audited by the job run). */
export const POST = (request: Request, ctx: RouteContext<'/api/staff/jobs/[name]/run'>) =>
  handle(async () => {
    const service = await staffContext(request);
    return jobs.runJobNow(service, await getScheduler(), (await ctx.params).name);
  });
