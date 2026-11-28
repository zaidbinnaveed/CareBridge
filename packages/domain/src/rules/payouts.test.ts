import { describe, expect, it } from 'vitest';
import { PAYOUT_HOLD_REASONS } from '../enums.ts';
import {
  PAYOUT_HOLD_MESSAGES,
  payPeriodContaining,
  payoutHoldReasons,
  payoutStatusFor,
  timesheetPayCents,
} from './payouts.ts';

const approved = { status: 'APPROVED' as const, documentationComplete: true };

describe('BR-12 payout hold reasons', () => {
  it('no holds when hours approved, documentation complete and tax forms complete', () => {
    const reasons = payoutHoldReasons({ taxFormsComplete: true, timesheets: [approved, approved] });
    expect(reasons).toEqual([]);
    expect(payoutStatusFor(reasons)).toBe('READY');
  });

  it('holds for hours not fully approved', () => {
    expect(
      payoutHoldReasons({
        taxFormsComplete: true,
        timesheets: [approved, { status: 'IN_REVIEW', documentationComplete: true }],
      }),
    ).toEqual(['HOURS_NOT_APPROVED']);
  });

  it('holds for a missing documentation flag', () => {
    expect(
      payoutHoldReasons({
        taxFormsComplete: true,
        timesheets: [{ status: 'HELD_FOR_DOCUMENTATION', documentationComplete: false }],
      }),
    ).toEqual(['DOCUMENTATION_INCOMPLETE']);
  });

  it('N-2.5 acceptance: held with a visible reason when tax forms are missing, released once submitted', () => {
    const held = payoutHoldReasons({ taxFormsComplete: false, timesheets: [approved] });
    expect(held).toEqual(['TAX_FORMS_INCOMPLETE']);
    expect(payoutStatusFor(held)).toBe('HELD');
    expect(PAYOUT_HOLD_MESSAGES.TAX_FORMS_INCOMPLETE).toMatch(/tax forms/i);

    const released = payoutHoldReasons({ taxFormsComplete: true, timesheets: [approved] });
    expect(payoutStatusFor(released)).toBe('READY');
  });

  it('reports every reason at once', () => {
    expect(
      payoutHoldReasons({
        taxFormsComplete: false,
        timesheets: [{ status: 'SUBMITTED', documentationComplete: false }],
      }),
    ).toEqual(['HOURS_NOT_APPROVED', 'DOCUMENTATION_INCOMPLETE', 'TAX_FORMS_INCOMPLETE']);
  });

  it('N-6.2 every hold reason has a plain-language message', () => {
    for (const reason of PAYOUT_HOLD_REASONS) {
      expect(PAYOUT_HOLD_MESSAGES[reason].length).toBeGreaterThan(20);
      expect(PAYOUT_HOLD_MESSAGES[reason]).not.toMatch(/[A-Z]{3,}_/);
    }
  });
});

describe('pay calculation (assumption 4)', () => {
  const base = {
    hourlyRateCents: 5500,
    clinicalMinutes: 480,
    nonClinicalMinutes: 0,
    surchargeTags: [] as ('HOLIDAY' | 'RUSH')[],
    multiplierPct: { HOLIDAY: 150, RUSH: 125 },
  };
  it('pays hourly rate x approved minutes in integer cents', () => {
    expect(timesheetPayCents(base)).toBe(44_000);
    expect(timesheetPayCents({ ...base, clinicalMinutes: 400, nonClinicalMinutes: 85 })).toBe(
      44_458,
    );
  });
  it('applies the highest surcharge multiplier, not a compound one', () => {
    expect(timesheetPayCents({ ...base, surchargeTags: ['RUSH'] })).toBe(55_000);
    expect(timesheetPayCents({ ...base, surchargeTags: ['RUSH', 'HOLIDAY'] })).toBe(66_000);
  });
  it('a multiplier of 100 means no uplift', () => {
    const none = { HOLIDAY: 100, RUSH: 100 };
    expect(timesheetPayCents({ ...base, surchargeTags: ['HOLIDAY'], multiplierPct: none })).toBe(
      44_000,
    );
  });
});

describe('Mon-Sun pay periods (assumption 5)', () => {
  it.each([
    ['2026-11-23', '2026-11-23', '2026-11-29'], // Monday
    ['2026-11-26', '2026-11-23', '2026-11-29'], // Thursday
    ['2026-11-29', '2026-11-23', '2026-11-29'], // Sunday
    ['2026-12-31', '2026-12-28', '2027-01-03'], // across a year end
  ])('%s falls in %s..%s', (date, start, end) => {
    expect(payPeriodContaining(date)).toEqual({ start, end });
  });
});
