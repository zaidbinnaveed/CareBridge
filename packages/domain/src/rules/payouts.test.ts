import { describe, expect, it } from 'vitest';
import { PAYOUT_HOLD_REASONS } from '../enums.ts';
import { PAYOUT_HOLD_MESSAGES, payoutHoldReasons, payoutStatusFor } from './payouts.ts';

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
