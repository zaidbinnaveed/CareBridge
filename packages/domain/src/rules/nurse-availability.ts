import type { AvailabilityWindowDto } from '../read-models/nurse.ts';
import { isAssignableStage } from './nurse-onboarding.ts';
import type { NurseStage } from '../enums.ts';

export type NurseAvailability =
  'AVAILABLE' | 'SCHEDULED' | 'OUTSIDE_HOURS' | 'HOURS_UNSET' | 'INELIGIBLE';

/** Snapshot in the business time zone. A declared window is not a staffing guarantee. */
export function nurseAvailability(
  stage: NurseStage,
  windows: readonly AvailabilityWindowDto[],
  scheduled: boolean,
  now: Date,
  timeZone: string,
): NurseAvailability {
  if (scheduled) return 'SCHEDULED';
  if (!isAssignableStage(stage)) return 'INELIGIBLE';
  if (!windows.length) return 'HOURS_UNSET';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (name: string) => parts.find(({ type }) => type === name)?.value;
  const day = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday') ?? '') + 1;
  const time = `${get('hour')}:${get('minute')}`;
  return windows.some((w) => w.day === day && w.from <= time && time < w.to)
    ? 'AVAILABLE'
    : 'OUTSIDE_HOURS';
}
