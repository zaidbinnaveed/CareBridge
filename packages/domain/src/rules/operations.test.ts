import { describe, expect, it } from 'vitest';
import { callbackDeadline, estimateQuote } from './operations.ts';

describe('Operations business rules', () => {
  it('holds the callback clock outside working hours, across weekends and holidays', () => {
    const hours = [1, 2, 3, 4, 5].map((dayOfWeek) => ({
      dayOfWeek,
      isOpen: true,
      opensAtMin: 540,
      closesAtMin: 1020,
      timeZone: 'America/New_York',
    }));
    const received = new Date('2026-03-06T21:30:15Z');
    const holidays = new Set(['2026-03-09']);
    expect(callbackDeadline(received, 120, hours, holidays)?.toISOString()).toBe(
      '2026-03-10T14:30:15.000Z',
    );
    expect(callbackDeadline(received, 120, [], holidays)).toBeNull();
  });

  it('uses integer cents and excludes metered add-ons from the estimated weekly cost', () => {
    const rates = {
      currency: 'PKR',
      hourly: { RN: 180_000, LPN: 135_000, CNA: 95_000 },
      meteredUnitCents: 50_000,
    };
    expect(estimateQuote(rates, 'RN', 40, 7_199_999)).toBeNull();
    expect(estimateQuote(rates, 'RN', 40, 7_200_000)).toMatchObject({
      weeklyCents: 7_200_000,
      meteredQuantity: 0,
      currency: 'PKR',
    });
  });
});
