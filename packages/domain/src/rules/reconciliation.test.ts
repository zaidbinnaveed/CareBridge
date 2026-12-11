import { expect, it } from 'vitest';
import { atNteThreshold, chargeForMinutes, weeklyRetainerSpend } from './reconciliation.ts';

it('prices approved minutes in minor units and uses exact threshold boundaries', () => {
  expect(chargeForMinutes(10_000, 61)).toBe(10_167);
  expect(chargeForMinutes(10_000, 0)).toBeNull();
  expect(atNteThreshold(79, 100, 80)).toBe(false);
  expect(atNteThreshold(80, 100, 80)).toBe(true);
});

it('attributes a Monday drawdown to the care week specified by the invoice', () => {
  const ledger = [
    {
      kind: 'DRAWDOWN',
      amountCents: -35_000,
      invoiceId: 'invoice',
      occurredAt: new Date('2026-12-07T06:00Z'),
    },
    {
      kind: 'DEPOSIT',
      amountCents: 100_000,
      invoiceId: null,
      occurredAt: new Date('2026-12-02T06:00Z'),
    },
  ];
  const invoices = [{ id: 'invoice', periodStart: new Date('2026-11-30T00:00Z') }];
  expect(
    weeklyRetainerSpend(
      ledger,
      invoices,
      { start: '2026-11-30', end: '2026-12-06' },
      'Asia/Karachi',
    ),
  ).toBe(35_000);
  expect(
    weeklyRetainerSpend(
      ledger,
      invoices,
      { start: '2026-12-07', end: '2026-12-13' },
      'Asia/Karachi',
    ),
  ).toBe(0);
});
