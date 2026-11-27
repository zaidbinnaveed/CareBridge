/**
 * BR-12 / N-2.5 / N-6.2: payout holds. A payout is held if any of: hours not
 * fully approved, documentation flag missing, tax forms incomplete. The
 * reasons are computed once by this function and STORED on Payout.holdReasons
 * (not computed on the fly when displayed).
 */
import type { PayoutHoldReason, PayoutStatus, TimesheetStatus } from '../enums.ts';

export interface PayoutFacts {
  readonly taxFormsComplete: boolean;
  readonly timesheets: readonly {
    readonly status: TimesheetStatus;
    readonly documentationComplete: boolean;
  }[];
}

const APPROVAL_CHAIN_DONE: readonly TimesheetStatus[] = ['APPROVED', 'HELD_FOR_DOCUMENTATION'];

export function payoutHoldReasons(facts: PayoutFacts): PayoutHoldReason[] {
  const reasons: PayoutHoldReason[] = [];
  if (facts.timesheets.some((t) => !APPROVAL_CHAIN_DONE.includes(t.status))) {
    reasons.push('HOURS_NOT_APPROVED');
  }
  if (
    facts.timesheets.some((t) => t.status === 'HELD_FOR_DOCUMENTATION' || !t.documentationComplete)
  ) {
    reasons.push('DOCUMENTATION_INCOMPLETE');
  }
  if (!facts.taxFormsComplete) reasons.push('TAX_FORMS_INCOMPLETE');
  return reasons;
}

/** Status a payout should take given its stored hold reasons. */
export function payoutStatusFor(holdReasons: readonly PayoutHoldReason[]): PayoutStatus {
  return holdReasons.length > 0 ? 'HELD' : 'READY';
}

/** N-6.2: plain-language explanations shown to the nurse. */
export const PAYOUT_HOLD_MESSAGES: Record<PayoutHoldReason, string> = {
  HOURS_NOT_APPROVED:
    'Some of your hours for this period have not been fully approved yet. Payment is released once every approval is complete.',
  DOCUMENTATION_INCOMPLETE:
    'Shift documentation has not been marked complete yet. Payment is released as soon as it is.',
  TAX_FORMS_INCOMPLETE:
    'Your tax forms are not complete. Please submit them so we can release your payment.',
};
