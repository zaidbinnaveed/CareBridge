/** BR-6: shift length is at least 8 h and at most 16 h (inclusive). */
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
