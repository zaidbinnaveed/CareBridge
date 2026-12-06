import { jobs } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';
import { getScheduler } from '@/server/runtime';

/** Background jobs: schedules, next runs and recent outcomes (Clinical Exec / Ops Exec). */
export const GET = (request: Request) =>
  handle(async () => jobs.listJobs(await staffContext(request), await getScheduler()));
