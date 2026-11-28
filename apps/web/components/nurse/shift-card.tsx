import type { NurseShiftSummaryDto } from '@carebridge/domain';
import { Badge } from '@carebridge/ui';
import Link from 'next/link';
import { formatDate, formatTime } from '@/lib/format';
import { SHIFT_STATUS, labelOf } from '@/lib/labels';

/** One shift in a list (N-3.1): when, who (display name or working ID), where (city only). */
export function ShiftCard({ shift }: { shift: NurseShiftSummaryDto }) {
  const s = labelOf(SHIFT_STATUS, shift.status);
  return (
    <li>
      <Link
        href={`/nurse/shifts/${shift.id}`}
        className="block rounded-xl border border-border bg-surface p-4 hover:bg-surface-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-semibold">{formatDate(shift.startsAt, shift.timeZone)}</p>
            <p className="text-muted">
              {formatTime(shift.startsAt, shift.timeZone)} to{' '}
              {formatTime(shift.endsAt, shift.timeZone)} · {shift.roleTier}
            </p>
          </div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <p className="mt-2">
          {shift.patient.label} · {shift.city}
        </p>
      </Link>
    </li>
  );
}
