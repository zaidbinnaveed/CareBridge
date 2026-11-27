import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isValidTimeZone,
  localDateInZone,
  minutesBetween,
  yearInTimeZone,
} from './time.ts';

const PKT = 'Asia/Karachi';

describe('localDateInZone / yearInTimeZone (business time zone Asia/Karachi, UTC+5)', () => {
  it('a record created at 23:30 PKT on 31 December keeps that year', () => {
    const at = new Date('2026-12-31T18:30:00Z'); // 23:30 PKT
    expect(localDateInZone(at, PKT)).toBe('2026-12-31');
    expect(yearInTimeZone(at, PKT)).toBe(2026);
  });

  it('00:30 PKT on 1 January is the new year in PKT while UTC is still 31 December', () => {
    const at = new Date('2026-12-31T19:30:00Z'); // 00:30 PKT, 1 Jan 2027
    expect(localDateInZone(at, PKT)).toBe('2027-01-01');
    expect(yearInTimeZone(at, PKT)).toBe(2027);
    expect(yearInTimeZone(at, 'UTC')).toBe(2026);
  });

  it('PKT has no daylight saving: midnight is 19:00Z all year', () => {
    for (const month of ['01', '04', '07', '10']) {
      expect(localDateInZone(new Date(`2027-${month}-14T18:59:59Z`), PKT)).toBe(`2027-${month}-14`);
      expect(localDateInZone(new Date(`2027-${month}-14T19:00:00Z`), PKT)).toBe(`2027-${month}-15`);
    }
  });

  it('throws on an unknown time zone', () => {
    expect(() => localDateInZone(new Date(), 'Not/AZone')).toThrow(RangeError);
    expect(isValidTimeZone('Not/AZone')).toBe(false);
    expect(isValidTimeZone(PKT)).toBe(true);
  });
});

describe('daysBetween / addDays / minutesBetween', () => {
  it('counts calendar days, including across month and year ends', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2027-03-01', '2027-02-27')).toBe(-2);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2); // leap year
  });

  it('adds days', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-01-02', -3)).toBe('2026-12-30');
  });

  it('rejects malformed dates', () => {
    expect(() => daysBetween('2026-1-1', '2026-01-02')).toThrow(RangeError);
  });

  it('measures minutes between instants', () => {
    expect(minutesBetween(new Date('2027-01-01T08:00Z'), new Date('2027-01-01T16:15Z'))).toBe(495);
  });
});
