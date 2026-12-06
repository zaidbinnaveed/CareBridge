import { describe, expect, it } from 'vitest';
import { nurseAvailability } from './nurse-availability.ts';

describe('staff roster availability', () => {
  const now = new Date('2026-12-06T19:00:00Z'); // Monday at midnight in Karachi
  const timeZone = 'Asia/Karachi';
  const windows = [{ day: 1, from: '00:00', to: '08:00' }];

  it('uses a half-open window in the business time zone', () => {
    expect(nurseAvailability('BENCH_APPROVED', windows, false, now, timeZone)).toBe('AVAILABLE');
    expect(nurseAvailability('BENCH_APPROVED', windows, false, now, 'UTC')).toBe('OUTSIDE_HOURS');
    expect(
      nurseAvailability(
        'BENCH_APPROVED',
        windows,
        false,
        new Date('2026-12-07T03:00:00Z'),
        timeZone,
      ),
    ).toBe('OUTSIDE_HOURS');
  });

  it('distinguishes bookings, holds and unpublished hours', () => {
    expect(nurseAvailability('BENCH_APPROVED', windows, true, now, timeZone)).toBe('SCHEDULED');
    expect(nurseAvailability('BENCH_APPROVED', [], false, now, timeZone)).toBe('HOURS_UNSET');
    expect(nurseAvailability('BENCH_HOLD', windows, false, now, timeZone)).toBe('INELIGIBLE');
    expect(nurseAvailability('BENCH_HOLD', windows, true, now, timeZone)).toBe('SCHEDULED');
  });
});
