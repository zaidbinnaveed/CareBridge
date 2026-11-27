/**
 * BR-13: fatigue soft warning to staff (never a block) for
 *   - N consecutive days each with a 16 h shift (default 3), or
 *   - a long same-nurse streak on one episode (default 7 consecutive days,
 *     master-plan assumption 7).
 * Days are calendar days in the business time zone. Thresholds come from
 * SystemSetting (`fatigue.consecutiveLongDays`, `fatigue.sameNurseStreakDays`).
 */
import { addDays, localDateInZone, minutesBetween, type LocalDate } from '../time.ts';
import { MAX_SHIFT_MINUTES } from './shifts.ts';

export interface FatigueShift {
  readonly episodeId: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
}

export type FatigueWarning =
  | { readonly kind: 'CONSECUTIVE_LONG_DAYS'; readonly days: number; readonly endingOn: LocalDate }
  | {
      readonly kind: 'SAME_NURSE_STREAK';
      readonly episodeId: string;
      readonly days: number;
      readonly endingOn: LocalDate;
    };

/** Longest run of consecutive dates; returns its length and last date. */
function longestRun(dates: Iterable<LocalDate>): { days: number; endingOn: LocalDate } | null {
  const sorted = [...new Set(dates)].sort();
  let best: { days: number; endingOn: LocalDate } | null = null;
  let run = 0;
  let prev: LocalDate | null = null;
  for (const d of sorted) {
    run = prev !== null && addDays(prev, 1) === d ? run + 1 : 1;
    if (!best || run >= best.days) best = { days: run, endingOn: d };
    prev = d;
  }
  return best;
}

/**
 * Warnings for one nurse's shifts (existing plus the one being proposed).
 * Each shift counts on the calendar date it starts.
 */
export function fatigueWarnings(
  shifts: readonly FatigueShift[],
  timeZone: string,
  thresholds: { readonly consecutiveLongDays?: number; readonly sameNurseStreakDays?: number } = {},
): FatigueWarning[] {
  const longDaysLimit = thresholds.consecutiveLongDays ?? 3;
  const streakLimit = thresholds.sameNurseStreakDays ?? 7;
  const warnings: FatigueWarning[] = [];

  const longDays = shifts
    .filter((s) => minutesBetween(s.startsAt, s.endsAt) >= MAX_SHIFT_MINUTES)
    .map((s) => localDateInZone(s.startsAt, timeZone));
  const longRun = longestRun(longDays);
  if (longRun && longRun.days >= longDaysLimit) {
    warnings.push({ kind: 'CONSECUTIVE_LONG_DAYS', ...longRun });
  }

  const byEpisode = new Map<string, LocalDate[]>();
  for (const s of shifts) {
    const list = byEpisode.get(s.episodeId) ?? [];
    list.push(localDateInZone(s.startsAt, timeZone));
    byEpisode.set(s.episodeId, list);
  }
  for (const [episodeId, dates] of byEpisode) {
    const run = longestRun(dates);
    if (run && run.days >= streakLimit)
      warnings.push({ kind: 'SAME_NURSE_STREAK', episodeId, ...run });
  }
  return warnings;
}
