/**
 * Job schedules in the BUSINESS time zone (SystemSetting business.timeZone,
 * never hard-coded): "daily at 00:15", "weekly on Monday at 06:00", or
 * "every 15 minutes". `nextRunAt` is pure and tested across DST changes;
 * `toCron` gives the equivalent cron expression for pg-boss (Stage 6), which
 * takes the time zone separately.
 */

export type Schedule =
  | { readonly kind: 'daily'; readonly at: string }
  | { readonly kind: 'weekly'; readonly weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7; readonly at: string }
  | { readonly kind: 'every'; readonly minutes: number };

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function parts(at: Date, timeZone: string) {
  const p = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(at);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1;
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: Number(get('hour')) * 60 + Number(get('minute')),
    weekday,
  };
}

/** The UTC instant at which the wall clock in `timeZone` shows `date` + `hhmm`. */
export function zonedInstant(date: string, hhmm: string, timeZone: string): Date {
  const guess = new Date(`${date}T${hhmm}:00Z`);
  // Two passes handle offsets that differ either side of a DST change.
  let t = guess.getTime();
  for (let i = 0; i < 2; i++) {
    const seen = parts(new Date(t), timeZone);
    const seenMs = Date.parse(`${seen.date}T00:00:00Z`) + seen.minutes * 60_000;
    t += guess.getTime() - seenMs;
  }
  return new Date(t);
}

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The first run strictly after `after`. */
export function nextRunAt(schedule: Schedule, after: Date, timeZone: string): Date {
  if (schedule.kind === 'every') {
    if (!Number.isInteger(schedule.minutes) || schedule.minutes <= 0)
      throw new RangeError('minutes > 0');
    const step = schedule.minutes * 60_000;
    return new Date(Math.floor(after.getTime() / step) * step + step);
  }
  if (!HHMM.test(schedule.at)) throw new RangeError(`bad time ${schedule.at}`);
  const today = parts(after, timeZone);
  for (let d = 0; d <= 8; d++) {
    const date = addDays(today.date, d);
    const candidate = zonedInstant(date, schedule.at, timeZone);
    if (candidate.getTime() <= after.getTime()) continue;
    if (schedule.kind === 'weekly' && parts(candidate, timeZone).weekday !== schedule.weekday)
      continue;
    return candidate;
  }
  throw new Error('no run within 8 days');
}

/** Cron expression for pg-boss (minute hour day month weekday), in the business time zone. */
export function toCron(schedule: Schedule): string {
  if (schedule.kind === 'every') return `*/${schedule.minutes} * * * *`;
  const [h, m] = schedule.at.split(':').map(Number) as [number, number];
  return schedule.kind === 'daily' ? `${m} ${h} * * *` : `${m} ${h} * * ${schedule.weekday % 7}`;
}
