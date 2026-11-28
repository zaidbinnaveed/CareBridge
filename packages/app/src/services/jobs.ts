/** Staff view of background jobs: list, history, run now (Clinical Exec / Ops Exec). */
import type { ServiceContext } from '../context.ts';
import type { JobScheduler } from '../jobs/scheduler.ts';
import { requireCan } from './support.ts';

export async function listJobs(ctx: ServiceContext, scheduler: JobScheduler) {
  requireCan(ctx, 'job.run', {});
  return { jobs: await scheduler.jobs(), history: scheduler.history(30) };
}

export async function runJobNow(ctx: ServiceContext, scheduler: JobScheduler, name: string) {
  requireCan(ctx, 'job.run', {});
  return scheduler.runNow(name);
}
