import { shifts, timesheets } from '@carebridge/app';
import { Badge, EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { CreateTimesheetButton } from '@/components/nurse/create-timesheet-button';
import { formatDate, formatMinutes } from '@/lib/format';
import { TIMESHEET_STATUS, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Timesheets | CareBridge Nurse' };

/** Screen 9 (list): status and history of timesheets (N-5.2, N-5.3). */
export default async function TimesheetsPage() {
  const ctx = await nursePage();
  const [list, past] = await Promise.all([
    timesheets.listMyTimesheets(ctx),
    shifts.listMyShifts(ctx, 'past'),
  ]);
  const byShift = new Map(past.map((s) => [s.id, s]));
  const withoutTimesheet = past.filter(
    (s) => s.status === 'COMPLETED' && !list.some((t) => t.shiftId === s.id),
  );
  return (
    <div className="space-y-4">
      <PageHeader
        title="Timesheets"
        description="Submit hours for completed shifts and follow their approval."
      />
      {withoutTimesheet.length > 0 ? (
        <section aria-labelledby="todo-heading" className="space-y-2">
          <h2 id="todo-heading" className="text-lg font-semibold">
            Completed shifts without a timesheet
          </h2>
          <ul className="space-y-2">
            {withoutTimesheet.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3"
              >
                <span>
                  {formatDate(s.startsAt, s.timeZone)} · {s.patient.label}
                </span>
                <CreateTimesheetButton shiftId={s.id} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="history-heading" className="space-y-2">
        <h2 id="history-heading" className="text-lg font-semibold">
          My timesheets
        </h2>
        {list.length === 0 ? <EmptyState title="No timesheets yet" /> : null}
        <ul className="space-y-2">
          {list.map((t) => {
            const s = labelOf(TIMESHEET_STATUS, t.status);
            const shift = byShift.get(t.shiftId);
            return (
              <li key={t.id}>
                <Link
                  href={`/nurse/timesheets/${t.id}`}
                  className="cb-card block rounded-xl border border-border bg-surface p-4 hover:bg-surface-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">
                      {shift ? formatDate(shift.startsAt, shift.timeZone) : 'Shift'}
                    </span>
                    <Badge tone={s.tone}>{s.label}</Badge>
                  </div>
                  <p className="mt-1 text-muted">
                    {formatMinutes(t.clinicalMinutes)} clinical ·{' '}
                    {formatMinutes(t.nonClinicalMinutes)} non-clinical ·{' '}
                    {t.editable ? 'You can still edit this' : 'Locked'}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
