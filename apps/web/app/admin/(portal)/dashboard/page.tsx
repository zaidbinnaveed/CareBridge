import { management } from '@carebridge/app';
import { Card, PageHeader, Stat } from '@carebridge/ui';
import Link from 'next/link';
import { WorkspaceIcon } from '@/components/workspace-icon';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { staffPage } from '@/server/page';

export default async function DashboardPage() {
  const ctx = await staffPage('admin');
  const data = await readOrForbidden(() => management.dashboard(ctx));
  if (!data) return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Management dashboard"
        description={'Care delivery and approvals as of ' + data.asOf}
      />
      <div className="dashboard-grid">
        <Card className="shift-spotlight" aria-label="Care delivery summary">
          <div className="workspace-feature-icon">
            <WorkspaceIcon name="pulse" />
          </div>
          <h2 className="text-lg font-semibold">Care delivery</h2>
          <dl className="mt-5 grid grid-cols-2 gap-6">
            <Stat label="Active episodes" value={data.activeEpisodes} />
            <Stat label="Bench Approved nurses" value={data.benchApproved} />
          </dl>
        </Card>
        <Card className="space-y-3" aria-labelledby="attention-heading">
          <div className="workspace-feature-icon">
            <WorkspaceIcon name="tasks" />
          </div>
          <h2 id="attention-heading" className="text-lg font-semibold">
            Needs attention
          </h2>
          <dl className="workspace-metric-list">
            <Stat label="Overdue callbacks" value={data.overdueCallbacks} />
            <Stat label="Open timesheets" value={data.openTimesheets} />
          </dl>
        </Card>
      </div>
      <section className="mt-5 space-y-3" aria-labelledby="finance-heading">
        <h2 id="finance-heading" className="text-lg font-semibold">
          Financial review
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <Card className="finance-card">
            <Link href="/admin/reconciliation" className="flex items-center justify-between gap-3">
              <dl>
                <Stat label="Reconciliations awaiting review" value={data.readyForReview} />
              </dl>
              <WorkspaceIcon name="arrow" />
            </Link>
          </Card>
          <Card className="finance-card">
            <Link href="/admin/reports" className="flex items-center justify-between gap-3">
              <dl>
                <Stat label="Recorded NTE alerts" value={data.nteAlerts} />
              </dl>
              <WorkspaceIcon name="arrow" />
            </Link>
          </Card>
        </div>
      </section>
    </>
  );
}
