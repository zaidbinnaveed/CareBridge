import { describe, expect, it } from 'vitest';
import { formatMoney } from './money.ts';

describe('formatMoney (owner decision 2026-11-28: PKR shown as "Rs 12,500")', () => {
  it('formats PKR with the Rs prefix and no paisa when whole', () => {
    expect(formatMoney(1_250_000, 'PKR')).toBe('Rs 12,500');
    expect(formatMoney(0, 'PKR')).toBe('Rs 0');
    expect(formatMoney(123_456_789_00, 'PKR')).toBe('Rs 123,456,789');
  });
  it('shows paisa only when present', () => {
    expect(formatMoney(1_250_050, 'PKR')).toBe('Rs 12,500.50');
    expect(formatMoney(5, 'PKR')).toBe('Rs 0.05');
  });
  it('formats negatives with a leading sign', () => {
    expect(formatMoney(-1_250_000, 'PKR')).toBe('-Rs 12,500');
    expect(formatMoney(-5, null)).toBe('-0.05');
  });
  it('stays configurable: other ISO codes use the code and two decimals', () => {
    expect(formatMoney(123_456, 'USD')).toBe('USD 1,234.56');
    expect(formatMoney(123_456, 'XTS')).toBe('XTS 1,234.56');
  });
  it('shows the bare amount while the currency is unset', () => {
    expect(formatMoney(5, null)).toBe('0.05');
  });
  it('refuses fractional or unsafe amounts', () => {
    expect(() => formatMoney(1.5, 'PKR')).toThrow(RangeError);
    expect(() => formatMoney(Number.MAX_SAFE_INTEGER + 1, 'PKR')).toThrow(RangeError);
  });
});
