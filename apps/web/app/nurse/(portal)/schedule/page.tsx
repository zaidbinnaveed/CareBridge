import { shifts } from '@carebridge/app';
import { EmptyState, PageHeader, cn } from '@carebridge/ui';
import Link from 'next/link';
import { ShiftCard } from '@/components/nurse/shift-card';
import { addMonths, monthGrid } from '@/lib/calendar';
import { formatTime, localDateOf } from '@/lib/format';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Schedule | CareBridge Nurse' };

/** Screen 4: upcoming and past shifts, as a list or a month calendar (N-3.1). */
export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; month?: string; range?: string }>;
}) {
  const { view, month, range } = await searchParams;
  const ctx = await nursePage();
  const all = await shifts.listMyShifts(ctx, 'all');
  const nowMs = ctx.now().getTime();
  const upcoming = all.filter(
    (s) => new Date(s.endsAt).getTime() > nowMs && s.status !== 'COMPLETED',
  );
  const past = all.filter((s) => !upcoming.includes(s)).reverse();
  const calendar = view === 'calendar';
  const tz = all[0]?.timeZone ?? 'UTC';
  const today = localDateOf(ctx.now(), tz);
  const shown = /^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? '') ? (month as string) : today.slice(0, 7);

  const tab = (active: boolean) =>
    cn(
      'inline-flex min-h-11 items-center rounded-lg px-4 font-semibold',
      active ? 'bg-primary text-primary-fg' : 'border border-border bg-surface',
    );

  return (
    <div className="space-y-4">
      <PageHeader title="Schedule" />
      <nav aria-label="Schedule view" className="workspace-segments flex gap-2">
        <Link
          href="/nurse/schedule"
          className={tab(!calendar)}
          aria-current={!calendar ? 'page' : undefined}
        >
          List
        </Link>
        <Link
          href="/nurse/schedule?view=calendar"
          className={tab(calendar)}
          aria-current={calendar ? 'page' : undefined}
        >
          Calendar
        </Link>
      </nav>

      {!calendar && (
        <nav aria-label="Shift history filter" className="flex flex-wrap gap-2">
          {(
            [
              ['all', 'All shifts'],
              ['upcoming', 'Upcoming shifts'],
              ['past', 'Past shifts'],
            ] as const
          ).map(([key, label]) => (
            <Link
              key={key}
              className="btn"
              href={key === 'all' ? '/nurse/schedule' : '/nurse/schedule?range=' + key}
              aria-current={
                key === (range === 'upcoming' || range === 'past' ? range : 'all')
                  ? 'page'
                  : undefined
              }
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {calendar ? (
        <Calendar key={shown} month={shown} today={today} shifts={all} tz={tz} />
      ) : (
        <div className="schedule-transition space-y-4" key={range ?? 'all'}>
          {range !== 'past' && (
            <section aria-labelledby="upcoming-heading" className="space-y-2">
              <h2 id="upcoming-heading" className="text-lg font-semibold">
                Upcoming
              </h2>
              {upcoming.length === 0 ? <EmptyState title="No upcoming shifts" /> : null}
              <ul className="space-y-2">
                {upcoming.map((s) => (
                  <ShiftCard key={s.id} shift={s} />
                ))}
              </ul>
            </section>
          )}
          {range !== 'upcoming' && (
            <section aria-labelledby="past-heading" className="space-y-2">
              <h2 id="past-heading" className="text-lg font-semibold">
                Past
              </h2>
              {past.length === 0 ? <p className="text-muted">No past shifts yet.</p> : null}
              <ul className="space-y-2">
                {past.map((s) => (
                  <ShiftCard key={s.id} shift={s} />
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}

function Calendar({
  month,
  today,
  shifts: list,
  tz,
}: {
  month: string;
  today: string;
  shifts: Awaited<ReturnType<typeof shifts.listMyShifts>>;
  tz: string;
}) {
  const weeks = monthGrid(month);
  const byDay = new Map<string, typeof list>();
  for (const s of list) {
    const d = localDateOf(s.startsAt, s.timeZone);
    byDay.set(d, [...(byDay.get(d) ?? []), s]);
  }
  const title = new Intl.DateTimeFormat('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
  return (
    <section
      aria-labelledby="cal-heading"
      className="schedule-calendar cb-card border border-border bg-surface p-2 sm:p-5"
    >
      <div className="flex items-center justify-between">
        <Link
          className="inline-flex min-h-11 items-center px-2 font-semibold text-primary"
          href={`/nurse/schedule?view=calendar&month=${addMonths(month, -1)}`}
        >
          ‹ Previous
        </Link>
        <h2 id="cal-heading" className="text-lg font-semibold">
          {title}
        </h2>
        <Link
          className="inline-flex min-h-11 items-center px-2 font-semibold text-primary"
          href={`/nurse/schedule?view=calendar&month=${addMonths(month, 1)}`}
        >
          Next ›
        </Link>
      </div>
      <table className="w-full table-fixed border-collapse text-center text-sm">
        <caption className="sr-only">
          Shifts in {title}; times in {tz}
        </caption>
        <thead>
          <tr>
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <th key={d} scope="col" className="py-1 font-medium text-muted">
                {d}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((day, j) => {
                const items = day ? (byDay.get(day) ?? []) : [];
                return (
                  <td
                    key={day ?? `blank-${i}-${j}`}
                    className={cn(
                      'h-16 border border-border align-top',
                      day === today && 'bg-primary-soft',
                    )}
                  >
                    {day ? (
                      <div className="flex h-full flex-col items-center p-0.5">
                        <span className={cn(day === today && 'font-bold')}>
                          {Number(day.slice(8))}
                        </span>
                        {items.map((s) => (
                          <Link
                            key={s.id}
                            href={`/nurse/shifts/${s.id}`}
                            className="mt-0.5 block w-full truncate rounded bg-primary px-0.5 text-xs text-primary-fg"
                            aria-label={`Shift ${day} at ${formatTime(s.startsAt, s.timeZone)}`}
                          >
                            {formatTime(s.startsAt, s.timeZone)}
                          </Link>
                        ))}
                      </div>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
