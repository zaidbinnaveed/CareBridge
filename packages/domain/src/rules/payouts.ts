/**
 * BR-12 / N-2.5 / N-6.2: payout holds. A payout is held if any of: hours not
 * fully approved, documentation flag missing, tax forms incomplete. The
 * reasons are computed once by this function and STORED on Payout.holdReasons
 * (not computed on the fly when displayed).
 */
import type { PayoutHoldReason, PayoutStatus, TimesheetStatus } from '../enums.ts';
import { addDays, type LocalDate } from '../time.ts';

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

// ---------------------------------------------------------------------------
// Pay calculation (master plan assumption 4) and pay periods (assumption 5)
// ---------------------------------------------------------------------------

export type SurchargeTag = 'HOLIDAY' | 'RUSH';

/**
 * Contractor pay for one approved timesheet, in integer cents:
 * hourly rate x approved minutes, times the surcharge multiplier. When a
 * timesheet carries several surcharge tags the HIGHEST multiplier applies
 * (they do not compound). Multipliers come from SystemSetting
 * `pay.surchargeMultiplierPct` (default 100 = no uplift until confirmed).
 */
export function timesheetPayCents(input: {
  readonly hourlyRateCents: number;
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
  readonly surchargeTags: readonly SurchargeTag[];
  readonly multiplierPct: Readonly<Record<SurchargeTag, number>>;
}): number {
  const minutes = input.clinicalMinutes + input.nonClinicalMinutes;
  const pct = Math.max(100, ...input.surchargeTags.map((t) => input.multiplierPct[t]));
  return Math.round((input.hourlyRateCents * minutes * pct) / (60 * 100));
}

/**
 * The Mon-Sun pay period (assumption 5, aligned with reconciliation) that
 * contains `date`, a calendar date in the business time zone.
 */
export function payPeriodContaining(date: LocalDate): { start: LocalDate; end: LocalDate } {
  // getUTCDay on a UTC-midnight date: 0 = Sunday ... 6 = Saturday.
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  const start = addDays(date, -((dow + 6) % 7));
  return { start, end: addDays(start, 6) };
}
