import { describe, expect, it } from 'vitest';
import { nextRunAt, toCron, zonedInstant } from './schedule.ts';

describe('job schedules in the business time zone', () => {
  it('daily at 00:15 Asia/Karachi is 19:15 UTC the day before', () => {
    const after = new Date('2026-12-01T10:00:00Z'); // 15:00 PKT on 1 Dec
    expect(nextRunAt({ kind: 'daily', at: '00:15' }, after, 'Asia/Karachi').toISOString()).toBe(
      '2026-12-01T19:15:00.000Z',
    );
  });

  it('runs later the same day when the time has not passed yet', () => {
    const after = new Date('2026-12-01T18:00:00Z'); // 23:00 PKT
    expect(nextRunAt({ kind: 'daily', at: '23:30' }, after, 'Asia/Karachi').toISOString()).toBe(
      '2026-12-01T18:30:00.000Z',
    );
  });

  it('weekly on Monday at 06:00', () => {
    const after = new Date('2026-12-01T10:00:00Z'); // Tuesday
    const next = nextRunAt({ kind: 'weekly', weekday: 1, at: '06:00' }, after, 'Asia/Karachi');
    expect(next.toISOString()).toBe('2026-12-07T01:00:00.000Z'); // Monday 06:00 PKT
  });

  it('respects daylight-saving changes in zones that have them', () => {
    // New York switches to EDT on 8 March 2026.
    expect(zonedInstant('2026-03-07', '02:30', 'America/New_York').toISOString()).toBe(
      '2026-03-07T07:30:00.000Z',
    );
    expect(zonedInstant('2026-03-09', '02:30', 'America/New_York').toISOString()).toBe(
      '2026-03-09T06:30:00.000Z',
    );
  });

  it('every N minutes aligns to the step', () => {
    const next = nextRunAt({ kind: 'every', minutes: 15 }, new Date('2026-12-01T10:07:00Z'), 'UTC');
    expect(next.toISOString()).toBe('2026-12-01T10:15:00.000Z');
  });

  it('maps to cron expressions for pg-boss', () => {
    expect(toCron({ kind: 'daily', at: '00:15' })).toBe('15 0 * * *');
    expect(toCron({ kind: 'weekly', weekday: 1, at: '06:00' })).toBe('0 6 * * 1');
    expect(toCron({ kind: 'weekly', weekday: 7, at: '06:00' })).toBe('0 6 * * 0');
    expect(toCron({ kind: 'every', minutes: 15 })).toBe('*/15 * * * *');
  });
});
