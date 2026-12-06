import { withJobLock } from '@carebridge/db';
import { PgBoss } from 'pg-boss';
import { loadSettings, type AppDeps } from '../context.ts';
import { nextRunAt, toCron } from './schedule.ts';
import { InMemoryJobScheduler, type JobDefinition, type JobScheduler } from './scheduler.ts';

/** pg-boss owns recurring delivery. Manual runs return the audited result directly. */
export class PgBossJobScheduler implements JobScheduler {
  readonly #boss: PgBoss;
  readonly #runner: InMemoryJobScheduler;
  readonly #deps: AppDeps;
  readonly #databaseUrl: string;
  #starting: Promise<void> | undefined;
  #timeZone: string | undefined;

  constructor(deps: AppDeps, databaseUrl: string) {
    this.#deps = deps;
    this.#databaseUrl = databaseUrl;
    this.#runner = new InMemoryJobScheduler(deps);
    this.#boss = new PgBoss(databaseUrl);
    this.#boss.on('error', (error) => console.error('[carebridge jobs]', error));
  }

  register(job: JobDefinition<never>): void {
    if (this.#starting) throw new Error('register jobs before starting pg-boss');
    this.#runner.register(job);
  }

  start(): Promise<void> {
    return (this.#starting ??= this.#start().catch((error: unknown) => {
      this.#starting = undefined;
      throw error;
    }));
  }

  async #start(): Promise<void> {
    const { businessTimeZone } = await loadSettings(this.#deps.repos);
    try {
      await this.#boss.start();
      for (const { name, schedule } of await this.#runner.jobs()) {
        await this.#boss.createQueue(name, { retryLimit: 0 });
        await this.#boss.schedule(name, toCron(schedule), null, { tz: businessTimeZone });
        await this.#boss.work(name, async () => {
          const result = await this.runNow(name);
          if (!result.ok) throw new Error(result.error ?? 'Job failed');
          return result;
        });
      }
      this.#timeZone = businessTimeZone;
    } catch (error) {
      await this.#boss.stop();
      throw error;
    }
  }

  async stop(): Promise<void> {
    await this.#starting;
    await this.#boss.stop();
    this.#starting = undefined;
    this.#timeZone = undefined;
  }

  async runNow(...[name, options]: Parameters<JobScheduler['runNow']>) {
    return withJobLock(this.#databaseUrl, name, () => this.#runner.runNow(name, options));
  }

  async jobs() {
    const timeZone = this.#timeZone;
    const now = this.#deps.now();
    return (await this.#runner.jobs()).map((job) => ({
      ...job,
      nextRunAt: timeZone ? nextRunAt(job.schedule, now, timeZone).toISOString() : null,
    }));
  }

  history(limit?: number) {
    return this.#runner.history(limit);
  }
}
