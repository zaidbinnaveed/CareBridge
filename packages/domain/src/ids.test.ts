import { describe, expect, it } from 'vitest';
import {
  formatEpisodeId,
  formatRecordId,
  formatReferralId,
  isEpisodeId,
  isReferralId,
  parseRecordId,
} from './ids.ts';
import { yearInTimeZone } from './time.ts';

describe('formatEpisodeId / formatReferralId', () => {
  it('formats EOC-YYYY-#### zero-padded to four digits', () => {
    expect(formatEpisodeId(2026, 1)).toBe('EOC-2026-0001');
    expect(formatEpisodeId(2026, 42)).toBe('EOC-2026-0042');
    expect(formatEpisodeId(2026, 9999)).toBe('EOC-2026-9999');
  });

  it('is not capped at 9,999: grows past four digits', () => {
    expect(formatEpisodeId(2027, 10000)).toBe('EOC-2027-10000');
    expect(formatReferralId(2027, 123456)).toBe('REF-2027-123456');
  });

  it('formats REF-YYYY-####', () => {
    expect(formatReferralId(2027, 7)).toBe('REF-2027-0007');
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects sequence %s', (seq) => {
    expect(() => formatEpisodeId(2026, seq)).toThrow(RangeError);
  });

  it.each([1999, 10000, 2026.5, Number.NaN])('rejects year %s', (year) => {
    expect(() => formatReferralId(year, 1)).toThrow(RangeError);
  });
});

describe('parseRecordId', () => {
  it.each([1, 123, 9999, 10000, 987654])('round-trips sequence %s', (sequence) => {
    for (const kind of ['episode', 'referral'] as const) {
      const id = formatRecordId(kind, 2026, sequence);
      expect(parseRecordId(id)).toEqual({ kind, year: 2026, sequence });
    }
  });

  it.each([
    '',
    'EOC-2026-1',
    'EOC-2026-001',
    'EOC-2026-00001', // non-canonical: extra leading zero
    'EOC-2026-01000', // non-canonical
    'eoc-2026-0001',
    'EOC2026-0001',
    'ABC-2026-0001',
    'EOC-2026-0000',
    'EOC-1999-0001',
    'EOC-26-0001',
    ' EOC-2026-0001',
    'EOC-2026-0001 ',
  ])('returns null for %j', (id) => {
    expect(parseRecordId(id)).toBeNull();
  });

  it('distinguishes episode and referral IDs', () => {
    expect(isEpisodeId('EOC-2026-0001')).toBe(true);
    expect(isEpisodeId('EOC-2027-10000')).toBe(true);
    expect(isEpisodeId('REF-2026-0001')).toBe(false);
    expect(isReferralId('REF-2026-0001')).toBe(true);
    expect(isReferralId('EOC-2026-0001')).toBe(false);
  });
});

describe('ID year in the business time zone (Asia/Karachi)', () => {
  it('a record created at 23:30 PKT on 31 December keeps that year', () => {
    const at = new Date('2026-12-31T18:30:00Z');
    expect(formatEpisodeId(yearInTimeZone(at, 'Asia/Karachi'), 1)).toBe('EOC-2026-0001');
  });

  it('a record created at 00:30 PKT on 1 January gets the new year, though UTC is still 31 December', () => {
    const at = new Date('2026-12-31T19:30:00Z');
    expect(formatEpisodeId(yearInTimeZone(at, 'Asia/Karachi'), 1)).toBe('EOC-2027-0001');
  });
});
