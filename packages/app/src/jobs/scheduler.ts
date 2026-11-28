/**
 * Background jobs. `JobScheduler` is the interface; Phase 1 runs on
 * `InMemoryJobScheduler` (timers in this process). Stage 6 adds a pg-boss
 * implementation (Postgres-backed queue, cron via `toCron`) behind the same
 * interface.
 *
 * Every run happens as a SYSTEM principal named after the job, is audited
 * (`job.run`), never overlaps with itself, and records its outcome. `runNow`
 * takes an explicit "now" so jobs can be time-travelled in tests.
 */
import { randomUUID } from 'node:crypto';
import { audit } from '../audit.ts';
import { contextFor } from '../app.ts';
import {
  NO_REQUEST,
  loadSettings,
  systemPrincipal,
  type AppDeps,
  type ServiceContext,
} from '../context.ts';
import { NotFoundError } from '../errors.ts';
import { nextRunAt, type Schedule } from './schedule.ts';

export interface JobDefinition<P = Record<string, unknown>> {
  readonly name: string;
  readonly description: string;
  readonly schedule: Schedule;
  run(ctx: ServiceContext, params: P): Promise<unknown>;
}

export interface JobRunRecord {
  readonly id: string;
  readonly job: string;
  /** The "now" the job ran as (differs from startedAt when time-travelled). */
  readonly asOf: string;
  readonly startedAt: string;
  readonly finishedAt: string;
  readonly ok: boolean;
  readonly summary: unknown;
  readonly error: string | null;
}

export interface JobInfo {
  readonly name: string;
  readonly description: string;
  readonly schedule: Schedule;
  readonly nextRunAt: string | null;
}

export interface JobScheduler {
  register(job: JobDefinition<never>): void;
  start(): Promise<void>;
  stop(): Promise<void>;
  runNow(
    name: string,
    options?: { readonly now?: Date; readonly params?: Record<string, unknown> },
  ): Promise<JobRunRecord>;
  jobs(): Promise<JobInfo[]>;
  history(limit?: number): JobRunRecord[];
}

export class InMemoryJobScheduler implements JobScheduler {
  readonly #deps: AppDeps;
  readonly #jobs = new Map<string, JobDefinition<Record<string, unknown>>>();
  readonly #timers = new Map<string, ReturnType<typeof setTimeout>>();
  readonly #next = new Map<string, Date>();
  readonly #running = new Map<string, Promise<JobRunRecord>>();
  readonly #history: JobRunRecord[] = [];
  #started = false;

  constructor(deps: AppDeps) {
    this.#deps = deps;
  }

  register(job: JobDefinition<never>): void {
    if (this.#jobs.has(job.name)) throw new Error(`job ${job.name} already registered`);
    this.#jobs.set(job.name, job as unknown as JobDefinition<Record<string, unknown>>);
    if (this.#started) void this.#arm(job.name);
  }

  async start(): Promise<void> {
    if (this.#started) return;
    this.#started = true;
    for (const name of this.#jobs.keys()) await this.#arm(name);
  }

  async stop(): Promise<void> {
    this.#started = false;
    for (const t of this.#timers.values()) clearTimeout(t);
    this.#timers.clear();
    this.#next.clear();
    await Promise.allSettled(this.#running.values());
  }

  async #arm(name: string): Promise<void> {
    const job = this.#jobs.get(name);
    if (!job || !this.#started) return;
    const settings = await loadSettings(this.#deps.repos);
    const now = this.#deps.now();
    const at = nextRunAt(job.schedule, now, settings.businessTimeZone);
    this.#next.set(name, at);
    // setTimeout caps at ~24.8 days; re-arm before then if needed.
    const delay = Math.min(at.getTime() - now.getTime(), 2 ** 31 - 1);
    const timer = setTimeout(() => {
      void this.runNow(name)
        .catch(() => undefined)
        .finally(() => void this.#arm(name));
    }, delay);
    timer.unref?.();
    this.#timers.set(name, timer);
  }

  async runNow(
    name: string,
    options: { readonly now?: Date; readonly params?: Record<string, unknown> } = {},
  ): Promise<JobRunRecord> {
    const job = this.#jobs.get(name);
    if (!job) throw new NotFoundError(`no job ${name}`);
    // Never overlap with itself: wait for a run in progress, then run again.
    const previous = this.#running.get(name);
    if (previous) await previous.catch(() => undefined);
    const run = this.#execute(job, options);
    this.#running.set(name, run);
    try {
      return await run;
    } finally {
      if (this.#running.get(name) === run) this.#running.delete(name);
    }
  }

  async #execute(
    job: JobDefinition<Record<string, unknown>>,
    options: { readonly now?: Date; readonly params?: Record<string, unknown> },
  ): Promise<JobRunRecord> {
    const asOf = options.now ?? this.#deps.now();
    const ctx = contextFor(this.#deps, systemPrincipal(job.name), NO_REQUEST, {
      now: () => options.now ?? this.#deps.now(),
    });
    const startedAt = new Date().toISOString();
    let ok = true;
    let summary: unknown = null;
    let error: string | null = null;
    try {
      summary = await job.run(ctx, options.params ?? {});
    } catch (e) {
      ok = false;
      error = e instanceof Error ? e.message : String(e);
    }
    const record: JobRunRecord = {
      id: randomUUID(),
      job: job.name,
      asOf: asOf.toISOString(),
      startedAt,
      finishedAt: new Date().toISOString(),
      ok,
      summary,
      error,
    };
    await ctx.repos.transaction(() =>
      audit(ctx, {
        action: 'job.run',
        entityType: 'Job',
        entityId: job.name,
        after: { ok, asOf: record.asOf, summary, error },
      }),
    );
    this.#history.unshift(record);
    this.#history.length = Math.min(this.#history.length, 200);
    return record;
  }

  async jobs(): Promise<JobInfo[]> {
    return [...this.#jobs.values()].map((j) => ({
      name: j.name,
      description: j.description,
      schedule: j.schedule,
      nextRunAt: this.#next.get(j.name)?.toISOString() ?? null,
    }));
  }

  history(limit = 50): JobRunRecord[] {
    return this.#history.slice(0, limit);
  }
}
