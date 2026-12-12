import { tasks } from '@carebridge/app';
import Link from 'next/link';
import { Badge, Card, EmptyState, PageHeader } from '@carebridge/ui';
import { WorkspaceIcon } from '@/components/workspace-icon';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { TaskDoneButton } from '@/components/staff/task-done-button';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';

const TASK_TYPE: Record<string, string> = {
  HANDOFF: 'Handoff',
  CREDENTIAL_IMPACT: 'Credential impact',
  GEO_EXCEPTION: 'Geolocation exception',
  TIMESHEET_EXCEPTION: 'Timesheet exception',
  RESTAFFING: 'Re-staffing',
  CALLBACK: 'Callback',
  OTHER: 'Other',
};

export default async function OpsTasksPage() {
  const ctx = await staffPage('ops');
  const rows = await readOrForbidden(() => tasks.listTasks(ctx, { open: true }));
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  const canWork = ctx.principal.actor.roles.some((r) =>
    ['CLINICAL_EXEC', 'OPS_EXEC', 'CARE_COORDINATOR', 'MEDICAL_ASSISTANT'].includes(r),
  );
  return (
    <>
      <PageHeader title="Tasks" description="Open operational tasks, newest first." />
      {rows && (
        <div className="ops-banner cb-card mb-5 flex items-center gap-4 border border-border p-4 sm:p-6">
          <div className="workspace-feature-icon">
            <WorkspaceIcon name="tasks" />
          </div>
          <div>
            <p className="text-sm text-muted">Open tasks in your queue</p>
            <p className="metric-number">{rows.length}</p>
          </div>
        </div>
      )}
      {rows === null ? (
        <NoAccess />
      ) : rows.length === 0 ? (
        <EmptyState title="No open tasks" />
      ) : (
        <ul className="space-y-3">
          {rows.map((t) => (
            <li key={t.id}>
              <Card aria-label={`Task: ${t.title}`} className="space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="text-lg font-semibold">{t.title}</h2>
                  <Badge
                    tone={
                      t.type === 'CREDENTIAL_IMPACT' || t.type === 'RESTAFFING' ? 'warning' : 'info'
                    }
                  >
                    {TASK_TYPE[t.type] ?? t.type}
                  </Badge>
                </div>
                {t.description ? <p className="text-sm">{t.description}</p> : null}
                <p className="text-sm text-muted">Created {formatDateTime(t.createdAt, tz)}</p>
                {t.type === 'HANDOFF' && t.episodeId && (
                  <Link className="text-sm underline" href={'/ops/episodes/' + t.episodeId}>
                    Open episode
                  </Link>
                )}
                {canWork && (t.type !== 'HANDOFF' || t.ownerId === ctx.principal.staffUserId) && (
                  <TaskDoneButton taskId={t.id} />
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
