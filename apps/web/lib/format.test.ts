import { describe, expect, it } from 'vitest';
import { formatMinutes, formatMoney, wallTimeNow, zonedWallTimeToIso } from './format';

describe('display formatting', () => {
  it('reads a typed wall time in the business zone, not the browser zone', () => {
    expect(zonedWallTimeToIso('2026-12-01T08:00', 'Asia/Karachi')).toBe('2026-12-01T03:00:00.000Z');
    expect(zonedWallTimeToIso('2026-07-01T08:00', 'America/New_York')).toBe(
      '2026-07-01T12:00:00.000Z',
    );
    expect(wallTimeNow('Asia/Karachi', new Date('2026-12-01T03:00:00Z'))).toBe('2026-12-01T08:00');
  });
  it('formats minutes and money', () => {
    expect(formatMinutes(725)).toBe('12 h 05 min');
    expect(formatMinutes(-20)).toBe('-0 h 20 min');
    expect(formatMoney(123456, 'XTS')).toBe('XTS 1,234.56');
    expect(formatMoney(5, null)).toBe('0.05');
  });
});
