import { management } from '@carebridge/app';
import { Card, PageHeader, Stat } from '@carebridge/ui';
import Link from 'next/link';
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
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <Stat label="Active episodes" value={data.activeEpisodes} />
        </Card>
        <Card>
          <Stat label="Overdue callbacks" value={data.overdueCallbacks} />
        </Card>
        <Card>
          <Stat label="Bench Approved nurses" value={data.benchApproved} />
        </Card>
        <Card>
          <Stat label="Open timesheets" value={data.openTimesheets} />
        </Card>
        <Card>
          <Link href="/admin/reconciliation">
            <Stat label="Reconciliations awaiting review" value={data.readyForReview} />
          </Link>
        </Card>
        <Card>
          <Link href="/admin/reports">
            <Stat label="Recorded NTE alerts" value={data.nteAlerts} />
          </Link>
        </Card>
      </div>
    </>
  );
}
