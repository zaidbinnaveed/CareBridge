import { NotFoundError, shifts } from '@carebridge/app';
import type { NurseShiftDetailDto } from '@carebridge/domain';
import { Alert, Badge, Card, Checkmark, PageHeader, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChecklistItemButton } from '@/components/nurse/checklist-item-button';
import { CreateTimesheetButton } from '@/components/nurse/create-timesheet-button';
import { formatDate, formatDateTime, formatTime } from '@/lib/format';
import { SHIFT_STATUS, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Shift | CareBridge Nurse' };

/**
 * Screen 5: date, times, role, service address with a map link, operational
 * instructions, checklist and handover status (N-3.2, N-3.3, N-4.2, N-4.4).
 * No diagnosis, medications, vitals or notes exist in this view (or anywhere).
 */
export default async function ShiftDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await nursePage();
  let data: Awaited<ReturnType<typeof shifts.getMyShift>>;
  try {
    data = await shifts.getMyShift(ctx, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const { shift, clock } = data;
  const tz = shift.timeZone;
  const status = labelOf(SHIFT_STATUS, shift.status);
  const detail = data.operationalDetails ? (shift as NurseShiftDetailDto) : null;
  const address = detail?.serviceAddress;
  const mapUrl = address
    ? `https://www.google.com/maps/search/?api=1&query=${address.lat},${address.lng}`
    : null;
  const clockedIn = clock.clockedInAt !== null;
  const done = clock.clockedOutAt !== null;

  return (
    <div className="space-y-4">
      <PageHeader
        title={`Shift: ${formatDate(shift.startsAt, tz)}`}
        description={`${formatTime(shift.startsAt, tz)} to ${formatTime(shift.endsAt, tz)} · ${shift.roleTier} · times in ${tz}`}
        actions={<Badge tone={status.tone}>{status.label}</Badge>}
      />

      {clock.pendingGeoException ? (
        <Alert tone="warning" title="Geolocation exception pending">
          Your care coordinator is reviewing your clock-
          {clock.pendingGeoException.kind === 'IN' ? 'in' : 'out'}.
        </Alert>
      ) : null}

      <div className="shift-detail-grid">
        <Card aria-labelledby="clock-heading" className="shift-clock-summary">
          <h2 id="clock-heading" className="text-lg font-semibold">
            Clock
          </h2>
          <p className="mt-1">
            Clocked in: {clock.clockedInAt ? formatDateTime(clock.clockedInAt, tz) : 'not yet'}
            <br />
            Clocked out: {clock.clockedOutAt ? formatDateTime(clock.clockedOutAt, tz) : 'not yet'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {!done && data.operationalDetails ? (
              <Link href={`/nurse/shifts/${shift.id}/clock`} className={buttonClass('primary')}>
                {clockedIn ? 'Clock out' : 'Clock in'}
              </Link>
            ) : null}
            {done && !clock.timesheetId ? <CreateTimesheetButton shiftId={shift.id} /> : null}
            {clock.timesheetId ? (
              <Link
                href={`/nurse/timesheets/${clock.timesheetId}`}
                className={buttonClass('secondary')}
              >
                View timesheet
              </Link>
            ) : null}
          </div>
        </Card>
        <Card className="shift-patient-card" aria-labelledby="patient-heading">
          <h2 id="patient-heading" className="text-lg font-semibold">
            Patient
          </h2>
          <p className="mt-1">{shift.patient.label}</p>
          {address ? (
            <>
              <h3 className="mt-3 font-semibold">Service address</h3>
              <address className="not-italic">
                {address.line1}
                {address.line2 ? <>, {address.line2}</> : null}
                <br />
                {address.city}, {address.region} {address.postalCode}
              </address>
              {mapUrl ? (
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mt-1 inline-block font-semibold text-primary underline"
                >
                  Open in maps
                </a>
              ) : null}
              <h3 className="mt-3 font-semibold">Operational instructions</h3>
              <p>{detail?.operationalInstructions ?? 'None.'}</p>
            </>
          ) : (
            <p className="mt-1 text-muted">
              The address is shown only while you are assigned to this shift.
            </p>
          )}
        </Card>

        {detail ? (
          <Card aria-labelledby="checklist-heading">
            <h2 id="checklist-heading" className="text-lg font-semibold">
              Checklist
            </h2>
            <p className="text-sm text-muted">Complete every item before you clock out.</p>
            <ul className="mt-2 space-y-2">
              {detail.checklist.map((item) => (
                <li key={item.key} className="flex items-center justify-between gap-2">
                  <span className={item.completed ? 'text-muted line-through' : ''}>
                    {item.label}
                  </span>
                  {item.completed ? (
                    <Badge tone="success">
                      <Checkmark completed /> Done
                    </Badge>
                  ) : clockedIn && !done ? (
                    <ChecklistItemButton shiftId={shift.id} itemKey={item.key} label={item.label} />
                  ) : (
                    <Badge>To do</Badge>
                  )}
                </li>
              ))}
            </ul>
          </Card>
        ) : null}

        {clock.relief ? (
          <Card aria-labelledby="handover-heading">
            <h2 id="handover-heading" className="text-lg font-semibold">
              Replacement handover
            </h2>
            <p className="mt-1">
              You can clock out once the relief nurse has clocked in and you have ticked the
              handover item.
            </p>
            <p className="mt-2">
              Relief nurse:{' '}
              <Badge tone={clock.relief.clockedIn ? 'success' : 'warning'}>
                {clock.relief.clockedIn ? 'Clocked in' : 'Not clocked in yet'}
              </Badge>
            </p>
          </Card>
        ) : null}
      </div>
      {data.operationalDetails ? (
        <Link
          href={`/nurse/channels/${shift.episodeId}`}
          className={buttonClass('secondary', true)}
        >
          Open episode team channel
        </Link>
      ) : null}
    </div>
  );
}
