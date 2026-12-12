import type { NurseShiftSummaryDto } from '@carebridge/domain';
import { Badge } from '@carebridge/ui';
import Link from 'next/link';
import { WorkspaceIcon } from '@/components/workspace-icon';
import { formatDate, formatMinutes, formatTime } from '@/lib/format';
import { SHIFT_STATUS, labelOf } from '@/lib/labels';

/** One shift in a list (N-3.1): when, who (display name or working ID), where (city only). */
export function ShiftCard({ shift }: { shift: NurseShiftSummaryDto }) {
  const s = labelOf(SHIFT_STATUS, shift.status);
  return (
    <li>
      <Link
        href={`/nurse/shifts/${shift.id}`}
        className="cb-card shift-list-card block rounded-xl border border-border bg-surface p-4 hover:bg-surface-2"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 gap-3">
            <div className="workspace-feature-icon">
              <WorkspaceIcon name="calendar" />
            </div>
            <div>
              <p className="font-semibold">{formatDate(shift.startsAt, shift.timeZone)}</p>
              <p className="text-muted">
                {formatTime(shift.startsAt, shift.timeZone)} to{' '}
                {formatTime(shift.endsAt, shift.timeZone)} · {shift.roleTier}
              </p>
            </div>
          </div>
          <Badge tone={s.tone}>{s.label}</Badge>
        </div>
        <p className="mt-2">
          {shift.patient.label} · {shift.city} ·{' '}
          {formatMinutes((+new Date(shift.endsAt) - +new Date(shift.startsAt)) / 60_000)}
        </p>
      </Link>
    </li>
  );
}
