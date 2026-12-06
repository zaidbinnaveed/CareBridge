import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHarness, DAY } from '../test/harness.ts';
import { registerPhase1Jobs } from './definitions.ts';
import { InMemoryJobScheduler } from './scheduler.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('in-memory job scheduler', () => {
  it('registers the Phase 1 jobs with schedules in the business time zone', async () => {
    const h = await createHarness(new Date('2026-12-01T10:00:00Z'));
    const s = new InMemoryJobScheduler(h.deps);
    registerPhase1Jobs(s);
    await s.start();
    const jobs = await s.jobs();
    expect(jobs.map((j) => j.name)).toEqual([
      'credential-expiry',
      'payout-run',
      'payout-rail-sync',
      'documentation-sync',
    ]);
    // 00:15 in Asia/Karachi (SystemSetting business.timeZone) = 19:15 UTC.
    expect(jobs[0]?.nextRunAt).toBe('2026-12-01T19:15:00.000Z');
    expect(jobs[1]?.nextRunAt).toBe('2026-12-07T01:00:00.000Z');
    await s.stop();
  });

  it('runs a job now as SYSTEM, time-travelled, and audits the run', async () => {
    const h = await createHarness();
    const s = new InMemoryJobScheduler(h.deps);
    registerPhase1Jobs(s);
    const asOf = new Date(h.now.getTime() + 30 * DAY);
    const record = await s.runNow('credential-expiry', { now: asOf });
    expect(record).toMatchObject({ job: 'credential-expiry', ok: true, asOf: asOf.toISOString() });
    // Bella's licence (45 days out) now has 15 days left: the 60- and 30-day thresholds are
    // both recorded; only the most urgent is emailed.
    expect(record.summary).toMatchObject({ alertsRecorded: 2, emailsSent: 1 });
    const entry = (await h.tables.audit.all()).find((a) => a.action === 'job.run');
    expect(entry).toMatchObject({ actorType: 'SYSTEM', entityId: 'credential-expiry' });
    expect(s.history()[0]?.id).toBe(record.id);
  });

  it('records a failure instead of throwing, and never overlaps a job with itself', async () => {
    const h = await createHarness();
    const s = new InMemoryJobScheduler(h.deps);
    const order: string[] = [];
    s.register({
      name: 'slow',
      description: 'test',
      schedule: { kind: 'every', minutes: 5 },
      run: async () => {
        order.push('start');
        await new Promise((r) => setTimeout(r, 20));
        order.push('end');
        return null;
      },
    });
    s.register({
      name: 'broken',
      description: 'test',
      schedule: { kind: 'every', minutes: 5 },
      run: async () => {
        throw new Error('boom');
      },
    });
    await Promise.all([s.runNow('slow'), s.runNow('slow'), s.runNow('slow')]);
    expect(order).toEqual(['start', 'end', 'start', 'end', 'start', 'end']);
    expect(await s.runNow('broken')).toMatchObject({ ok: false, error: 'boom' });
    await expect(s.runNow('missing')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('fires on its schedule', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const h = await createHarness(new Date('2026-12-01T10:07:00Z'));
    const s = new InMemoryJobScheduler(h.deps);
    const runs: string[] = [];
    s.register({
      name: 'tick',
      description: 'test',
      schedule: { kind: 'every', minutes: 15 },
      run: async (ctx) => {
        runs.push(ctx.now().toISOString());
        return null;
      },
    });
    await s.start();
    h.setNow(new Date('2026-12-01T10:15:00Z'));
    await vi.advanceTimersByTimeAsync(8 * 60_000);
    expect(runs).toEqual(['2026-12-01T10:15:00.000Z']);
    await s.stop();
  });

  it('the Monday payout-run job prepares the week that just ended', async () => {
    const h = await createHarness(new Date('2026-12-07T01:00:00Z')); // Monday 06:00 PKT
    const s = new InMemoryJobScheduler(h.deps);
    registerPhase1Jobs(s);
    const r = await s.runNow('payout-run');
    expect(r.summary).toMatchObject({ period: { start: '2026-11-30', end: '2026-12-06' } });
  });
});
