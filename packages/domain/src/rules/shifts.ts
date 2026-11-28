/**
 * BR-6: shift length is at least 8 h and at most 16 h (inclusive).
 * Role tier: exact match, or a recorded override to a higher tier.
 */
import type { NurseRoleTier } from '../enums.ts';
import { minutesBetween } from '../time.ts';

export const MIN_SHIFT_MINUTES = 8 * 60;
export const MAX_SHIFT_MINUTES = 16 * 60;

export type ShiftLengthResult =
  | { readonly ok: true; readonly minutes: number }
  | { readonly ok: false; readonly minutes: number; readonly reason: string };

export function validateShiftLength(startsAt: Date, endsAt: Date): ShiftLengthResult {
  const minutes = minutesBetween(startsAt, endsAt);
  if (minutes < MIN_SHIFT_MINUTES) {
    return { ok: false, minutes, reason: `shift is ${minutes} min; minimum is 8 h` };
  }
  if (minutes > MAX_SHIFT_MINUTES) {
    return { ok: false, minutes, reason: `shift is ${minutes} min; maximum is 16 h` };
  }
  return { ok: true, minutes };
}

// ---------------------------------------------------------------------------
// Role tier (owner decision 2026-11-28)
// ---------------------------------------------------------------------------

/** Higher number = higher tier: an RN can do an LPN's or a CNA's work, never the reverse. */
export const ROLE_TIER_RANK: Readonly<Record<NurseRoleTier, number>> = { RN: 3, LPN: 2, CNA: 1 };

export type RoleTierCheck =
  | { readonly ok: true; readonly overridden: false }
  | { readonly ok: true; readonly overridden: true; readonly reason: string }
  | {
      readonly ok: false;
      readonly code: 'TIER_MISMATCH' | 'LOWER_TIER' | 'OVERRIDE_REASON_REQUIRED';
      readonly message: string;
    };

/**
 * The nurse's tier must match the shift's tier exactly, unless a Care
 * Coordinator overrides to a HIGHER tier (e.g. an RN on an LPN shift) with a
 * recorded reason. A lower tier is never allowed, override or not. Whether the
 * caller may override at all is the policy's job (`shift.assign.tierOverride`).
 */
export function checkRoleTier(
  shiftTier: NurseRoleTier,
  nurseTier: NurseRoleTier,
  override: { readonly reason: string } | null = null,
): RoleTierCheck {
  if (nurseTier === shiftTier) return { ok: true, overridden: false };
  if (ROLE_TIER_RANK[nurseTier] < ROLE_TIER_RANK[shiftTier]) {
    return {
      ok: false,
      code: 'LOWER_TIER',
      message: `shift needs a ${shiftTier}; a ${nurseTier} can never be assigned to it`,
    };
  }
  if (!override) {
    return {
      ok: false,
      code: 'TIER_MISMATCH',
      message: `shift needs a ${shiftTier}; assigning a ${nurseTier} needs a tier override with a reason`,
    };
  }
  const reason = override.reason.trim();
  if (reason === '') {
    return {
      ok: false,
      code: 'OVERRIDE_REASON_REQUIRED',
      message: 'a tier override needs a reason',
    };
  }
  return { ok: true, overridden: true, reason };
}
