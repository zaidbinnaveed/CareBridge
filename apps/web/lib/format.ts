/**
 * Display formatting. Times are shown in the episode's (or business) time
 * zone passed in from the DTOs, never the browser's guess, so a nurse and the
 * office see the same clock.
 */

export function formatTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso),
  );
}

export function formatDate(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string, timeZone: string): string {
  return `${formatDate(iso, timeZone)}, ${formatTime(iso, timeZone)}`;
}

/** A calendar date "YYYY-MM-DD" as e.g. "Mon 1 Dec 2026". */
export function formatLocalDate(date: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(`${date}T00:00:00Z`));
}

export function formatMinutes(total: number): string {
  const sign = total < 0 ? '-' : '';
  const m = Math.abs(total);
  return `${sign}${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}

/** Money is integer cents; the currency is a setting that may still be unset (open question). */
export function formatMoney(cents: number, currency: string | null): string {
  const amount = (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency ? `${currency} ${amount}` : amount;
}

/** The calendar date of an instant in a zone, "YYYY-MM-DD". */
export function localDateOf(iso: string | Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(typeof iso === 'string' ? new Date(iso) : iso);
}

/**
 * A wall-clock time typed in a form ("YYYY-MM-DDTHH:mm") read as a time in
 * `timeZone` (the business or episode zone, never the browser's), as an ISO
 * instant with offset Z.
 */
export function zonedWallTimeToIso(local: string, timeZone: string): string {
  const asUtc = new Date(`${local}:00Z`);
  // The zone's offset at that moment: format the UTC guess in the zone and compare.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(asUtc);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const seen = new Date(
    `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}:00Z`,
  );
  const offsetMs = seen.getTime() - asUtc.getTime();
  return new Date(asUtc.getTime() - offsetMs).toISOString();
}

/** The current wall time in `timeZone`, as "YYYY-MM-DDTHH:mm" for a datetime-local input. */
export function wallTimeNow(timeZone: string, at = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}
