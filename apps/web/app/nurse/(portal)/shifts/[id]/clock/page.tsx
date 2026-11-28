import { NotFoundError, shifts } from '@carebridge/app';
import { PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ClockFlow } from '@/components/nurse/clock-flow';
import { formatDate, formatTime } from '@/lib/format';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Clock in or out | CareBridge Nurse' };

/** Screen 6: clock in / out with location permission and the exception request (N-4.x). */
export default async function ClockPage({ params }: { params: Promise<{ id: string }> }) {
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
  const mode = clock.clockedOutAt ? 'done' : clock.clockedInAt ? 'out' : 'in';
  return (
    <div className="space-y-4">
      <PageHeader
        title={mode === 'out' ? 'Clock out' : mode === 'in' ? 'Clock in' : 'Shift finished'}
        description={`${shift.patient.label} · ${formatDate(shift.startsAt, shift.timeZone)}, ${formatTime(shift.startsAt, shift.timeZone)} to ${formatTime(shift.endsAt, shift.timeZone)}`}
      />
      <ClockFlow
        shiftId={shift.id}
        mode={mode}
        pending={clock.pendingGeoException !== null}
        operational={data.operationalDetails}
      />
      <Link
        href={`/nurse/shifts/${shift.id}`}
        className="inline-block font-semibold text-primary underline"
      >
        Back to shift details
      </Link>
    </div>
  );
}
