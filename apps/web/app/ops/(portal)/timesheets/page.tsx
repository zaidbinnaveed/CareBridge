import { PageHeader } from '@carebridge/ui';
import { TimesheetQueue } from '@/components/staff/timesheet-queue';
import { staffPage } from '@/server/page';

export default async function OpsTimesheetsPage() {
  const ctx = await staffPage('ops');
  return (
    <>
      <PageHeader
        title="Timesheets"
        description="Variance exceptions, final sign-off and the documentation hold."
      />
      <TimesheetQueue ctx={ctx} />
    </>
  );
}
