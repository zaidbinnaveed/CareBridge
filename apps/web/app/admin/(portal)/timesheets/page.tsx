import { PageHeader } from '@carebridge/ui';
import { TimesheetQueue } from '@/components/staff/timesheet-queue';
import { staffPage } from '@/server/page';

export default async function AdminTimesheetsPage() {
  const ctx = await staffPage('admin');
  return (
    <>
      <PageHeader
        title="Timesheet approvals"
        description="Clinical hours: Clinical Executive. Non-clinical hours: Operations Executive. Then the Care Coordinator signs off."
      />
      <TimesheetQueue ctx={ctx} />
    </>
  );
}
