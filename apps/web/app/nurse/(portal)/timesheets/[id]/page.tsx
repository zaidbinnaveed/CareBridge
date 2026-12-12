import { NotFoundError, timesheets } from '@carebridge/app';
import { Alert, Badge, Card, PageHeader } from '@carebridge/ui';
import { WorkflowStep, WorkflowTimeline } from '@/components/v3/operations-components';
import { notFound } from 'next/navigation';
import { TimesheetEditor } from '@/components/nurse/timesheet-editor';
import { formatMinutes } from '@/lib/format';
import { APPROVAL_STEP, TIMESHEET_STATUS, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Timesheet | CareBridge Nurse' };

/** Screen 9 (detail): hours, clinical / non-clinical split, submit, outcome (N-5.1 to N-5.4). */
export default async function TimesheetPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await nursePage();
  let t: Awaited<ReturnType<typeof timesheets.getMyTimesheet>>;
  try {
    t = await timesheets.getMyTimesheet(ctx, id);
  } catch (e) {
    if (e instanceof NotFoundError) notFound();
    throw e;
  }
  const s = labelOf(TIMESHEET_STATUS, t.status);
  const returned = [...t.approvals].reverse().find((a) => a.decision !== 'APPROVED');
  return (
    <div className="space-y-4">
      <PageHeader title="Timesheet" actions={<Badge tone={s.tone}>{s.label}</Badge>} />
      {t.status === 'EXCEPTION' && returned ? (
        <Alert tone="warning" title="Returned for changes">
          {returned.note ?? 'Check the hours and submit again.'}
        </Alert>
      ) : null}
      {t.status === 'EXCEPTION' && !returned ? (
        <Alert tone="warning" title="Clocked time differs from the schedule">
          Your care coordinator will review it.
        </Alert>
      ) : null}
      {t.status === 'HELD_FOR_DOCUMENTATION' ? (
        <Alert tone="info" title="Approved, waiting for documentation">
          Payment waits until the shift documentation is marked complete.
        </Alert>
      ) : null}
      <Card>
        <dl className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-sm text-muted">Total</dt>
            <dd className="font-semibold">
              {formatMinutes(t.clinicalMinutes + t.nonClinicalMinutes)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Difference from schedule</dt>
            <dd className="font-semibold">{formatMinutes(t.varianceMinutes)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Clinical</dt>
            <dd>{formatMinutes(t.clinicalMinutes)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Non-clinical</dt>
            <dd>{formatMinutes(t.nonClinicalMinutes)}</dd>
          </div>
        </dl>
      </Card>
      {t.editable ? (
        <TimesheetEditor
          id={t.id}
          clinicalMinutes={t.clinicalMinutes}
          nonClinicalMinutes={t.nonClinicalMinutes}
          surchargeTags={t.surchargeTags}
          canSubmit={t.status === 'DRAFT' || t.status === 'EXCEPTION'}
        />
      ) : (
        <Alert tone={t.status === 'SUBMITTED' ? 'success' : 'info'}>
          {t.status === 'SUBMITTED'
            ? 'Submitted for approval. You can edit it again only if it is returned to you.'
            : 'This timesheet is locked: an approver has started on it.'}
        </Alert>
      )}
      <section aria-labelledby="approvals-heading" className="space-y-2">
        <h2 id="approvals-heading" className="text-lg font-semibold">
          Approvals
        </h2>
        {t.approvals.length === 0 ? <p className="text-muted">No decisions yet.</p> : null}
        <WorkflowTimeline label="Approval decisions">
          {t.approvals.map((a, i) => (
            <WorkflowStep key={i} completed={a.decision === 'APPROVED'}>
              <Card>
                <p className="font-semibold">{APPROVAL_STEP[a.step] ?? a.step}</p>
                <p>
                  {a.decision === 'APPROVED' ? 'Approved' : 'Returned'} ·{' '}
                  {new Intl.DateTimeFormat('en-GB', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  }).format(new Date(a.at))}
                </p>
                {a.note ? <p className="text-muted">{a.note}</p> : null}
              </Card>
            </WorkflowStep>
          ))}
        </WorkflowTimeline>
      </section>
    </div>
  );
}
