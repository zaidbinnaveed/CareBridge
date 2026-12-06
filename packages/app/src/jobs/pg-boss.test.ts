import { randomUUID } from 'node:crypto';
import { createTestDatabase, dropTestDatabase } from '@carebridge/db/testing';
import { PgBoss } from 'pg-boss';
import { expect, it, onTestFinished, vi } from 'vitest';
import { createPostgresApp } from '../app.ts';
import { PgBossJobScheduler } from './pg-boss.ts';

it.runIf(process.env.CAREBRIDGE_TEST_DB === 'postgres')(
  'delivers a queued job, serializes manual runs across workers, and audits all outcomes',
  async () => {
    const name = 'carebridge_test_jobs_' + randomUUID().replaceAll('-', '');
    const databaseUrl = await createTestDatabase(name);
    const initializing = createPostgresApp({
      databaseUrl,
      secretKey: new Uint8Array(32).fill(7),
      seed: { auth: null },
    });
    const schedulers: PgBossJobScheduler[] = [];
    const producer = new PgBoss({ connectionString: databaseUrl, schedule: false });
    producer.on('error', (error) => console.error(error));
    onTestFinished(async () => {
      try {
        await Promise.all([...schedulers.map((scheduler) => scheduler.stop()), producer.stop()]);
      } finally {
        try {
          await (await initializing.catch(() => undefined))?.close();
        } finally {
          await dropTestDatabase(name);
        }
      }
    });
    const app = await initializing;
    const first = new PgBossJobScheduler(app.deps, databaseUrl);
    const second = new PgBossJobScheduler(app.deps, databaseUrl);
    schedulers.push(first, second);

    const order: string[] = [];
    for (const scheduler of [first, second]) {
      scheduler.register({
        name: 'test-job',
        description: 'Integration test',
        schedule: { kind: 'daily', at: '00:15' },
        run: async (ctx, params: { fail?: boolean }) => {
          expect(ctx.principal.kind).toBe('system');
          order.push('start');
          await new Promise((resolve) => setTimeout(resolve, 30));
          order.push('end');
          if (params.fail) throw new Error('test failure');
          return { completed: true };
        },
      });
    }

    await first.start();
    await producer.start();
    expect(await producer.getSchedule('test-job')).toMatchObject({
      cron: '15 0 * * *',
      timezone: 'Asia/Karachi',
    });
    expect(await producer.send('test-job')).toBeTruthy();
    await vi.waitFor(() => expect(first.history()).toHaveLength(1), { timeout: 10_000 });

    const asOf = new Date('2031-01-01T00:00:00Z');
    const runs = await Promise.all([
      first.runNow('test-job', { now: asOf }),
      second.runNow('test-job', { now: asOf, params: { fail: true } }),
      first.runNow('test-job', { now: asOf }),
    ]);
    expect(runs[0]).toMatchObject({ ok: true, asOf: asOf.toISOString() });
    expect(runs[1]).toMatchObject({ ok: false, error: 'test failure' });
    expect(order).toEqual(Array.from({ length: 4 }, () => ['start', 'end']).flat());
    expect(
      await app.deps.repos.audit.list({ action: 'job.run', entityId: 'test-job' }),
    ).toHaveLength(4);
  },
  30_000,
);
