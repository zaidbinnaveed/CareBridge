/**
 * The timesheet approval queue (BR-9, BR-10, BR-11), shared by
 * /admin/timesheets and /ops/timesheets. Each viewer only sees the buttons
 * for steps their role can act on; the server enforces it regardless.
 */
import { timesheets, type ServiceContext } from '@carebridge/app';
import type { ApprovalStep, RoleKey } from '@carebridge/domain';
import { Badge, Card, EmptyState, Stat } from '@carebridge/ui';
import { WorkflowStep, WorkflowTimeline } from '@/components/v3/operations-components';
import { formatDateTime, formatMinutes } from '@/lib/format';
import { APPROVAL_STEP, TIMESHEET_STATUS, labelOf } from '@/lib/labels';
import { NoAccess, readOrForbidden, staffSettings } from './access';
import { TimesheetActions } from './timesheet-actions';

const STEP_FOR_ROLE: Partial<Record<RoleKey, ApprovalStep>> = {
  CLINICAL_EXEC: 'CLINICAL_EXEC',
  OPS_EXEC: 'OPS_EXEC',
  CARE_COORDINATOR: 'CC_FINAL',
};

export async function TimesheetQueue({ ctx }: { ctx: ServiceContext }) {
  if (ctx.principal.kind !== 'staff') return <NoAccess />;
  const roles = ctx.principal.actor.roles;
  const rows = await readOrForbidden(() =>
    timesheets.listStaffTimesheets(ctx, [
      'SUBMITTED',
      'IN_REVIEW',
      'EXCEPTION',
      'HELD_FOR_DOCUMENTATION',
      'APPROVED',
    ]),
  );
  if (rows === null) return <NoAccess />;
  if (rows.length === 0)
    return <EmptyState title="No timesheets waiting">Submitted timesheets appear here.</EmptyState>;
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  const mySteps = roles.flatMap((r) => (STEP_FOR_ROLE[r] ? [STEP_FOR_ROLE[r]] : []));
  const isCc = roles.includes('CARE_COORDINATOR');
  const canDoc = isCc || roles.includes('CLINICAL_EXEC') || roles.includes('OPS_EXEC');
  // Work first: anything still needing a decision before approved history.
  const ordered = [...rows].sort(
    (a, b) => Number(a.status === 'APPROVED') - Number(b.status === 'APPROVED'),
  );

  return (
    <ul className="space-y-3">
      {ordered.map((t) => {
        const s = labelOf(TIMESHEET_STATUS, t.status);
        const when = t.shift.startsAt ? formatDateTime(t.shift.startsAt, tz) : '';
        const steps = t.availableSteps.filter((step) => mySteps.includes(step));
        return (
          <li key={t.id}>
            <Card
              aria-label={`Timesheet for ${t.nurse.displayName}, ${when}`}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">
                    {t.nurse.displayName} · {t.shift.episodeCode}
                  </h2>
                  <p className="text-sm text-muted">{when}</p>
                </div>
                <Badge tone={s.tone}>{s.label}</Badge>
              </div>
              {t.exceptionReason ? (
                <p className="text-sm font-semibold text-warning">
                  {t.exceptionReason === 'VARIANCE'
                    ? 'Exception: clocked time differs from the schedule beyond tolerance'
                    : 'Exception: returned to the nurse for changes'}
                </p>
              ) : null}
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Clinical" value={formatMinutes(t.clinicalMinutes)} />
                <Stat label="Non-clinical" value={formatMinutes(t.nonClinicalMinutes)} />
                <Stat label="Variance" value={formatMinutes(t.varianceMinutes)} />
                <Stat
                  label="Documentation"
                  value={t.shift.documentationComplete ? 'Complete' : 'Not yet complete'}
                />
              </dl>
              {t.requiredSteps.length > 0 ? (
                <WorkflowTimeline label="Required approvals">
                  {t.requiredSteps.map((step, index) => {
                    const complete = t.approvedSteps.includes(step);
                    return (
                      <WorkflowStep key={step} completed={complete} marker={index + 1}>
                        <p className="font-semibold">{APPROVAL_STEP[step]}</p>
                        <p className="text-sm text-muted">{complete ? 'Approved' : 'Pending'}</p>
                      </WorkflowStep>
                    );
                  })}
                </WorkflowTimeline>
              ) : null}
              {t.approvals.length > 0 ? (
                <details>
                  <summary className="cursor-pointer text-sm font-medium">Approval history</summary>
                  <ul className="mt-2 space-y-1 text-sm">
                    {t.approvals.map((a, i) => (
                      <li key={i} className={a.cleared ? 'text-muted line-through' : ''}>
                        {APPROVAL_STEP[a.step]}: {a.decision.toLowerCase()} by {a.by},{' '}
                        {formatDateTime(a.at, tz)}
                        {a.note ? ` — “${a.note}”` : ''}
                        {a.cleared ? ' (cleared)' : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
              <TimesheetActions
                timesheetId={t.id}
                shiftId={t.shift.id}
                steps={steps.map((step) => ({ step, label: APPROVAL_STEP[step] ?? step }))}
                canAcceptVariance={
                  isCc && t.status === 'EXCEPTION' && t.exceptionReason === 'VARIANCE'
                }
                canMarkDocumentation={canDoc && t.status === 'HELD_FOR_DOCUMENTATION'}
              />
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
