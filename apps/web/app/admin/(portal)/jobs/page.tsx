import { jobs, type Schedule } from '@carebridge/app';
import { Badge, Card, EmptyState, PageHeader } from '@carebridge/ui';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { RunJobButton } from '@/components/staff/run-job-button';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';
import { getScheduler } from '@/server/runtime';

export const metadata = { title: 'Jobs | CareBridge Admin' };

const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const describe = (s: Schedule) =>
  s.kind === 'every'
    ? `Every ${s.minutes} minutes`
    : s.kind === 'daily'
      ? `Daily at ${s.at}`
      : `${DAYS[s.weekday]}s at ${s.at}`;

/** Background jobs: credential expiry, payout runs, rail and documentation syncs. */
export default async function AdminJobsPage() {
  const ctx = await staffPage('admin');
  const data = await readOrForbidden(async () => jobs.listJobs(ctx, await getScheduler()));
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  if (data === null) {
    return (
      <>
        <PageHeader title="Jobs" />
        <NoAccess />
      </>
    );
  }
  return (
    <>
      <PageHeader title="Jobs" description={`Schedules are in the business time zone (${tz}).`} />
      <ul className="space-y-3">
        {data.jobs.map((j) => (
          <li key={j.name}>
            <Card aria-label={`Job ${j.name}`} className="space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="font-mono font-semibold">{j.name}</h2>
                  <p className="text-sm text-muted">{j.description}</p>
                </div>
                <RunJobButton name={j.name} />
              </div>
              <p className="text-sm">
                {describe(j.schedule)} · next run:{' '}
                {j.nextRunAt ? formatDateTime(j.nextRunAt, tz) : 'timers not running (test mode)'}
              </p>
            </Card>
          </li>
        ))}
      </ul>
      <h2 className="mt-6 mb-2 text-lg font-semibold">Recent runs</h2>
      {data.history.length === 0 ? <EmptyState title="No runs yet" /> : null}
      <ul className="space-y-2">
        {data.history.map((r) => (
          <li key={r.id}>
            <Card className="p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold">{r.job}</span>
                <Badge tone={r.ok ? 'success' : 'danger'}>{r.ok ? 'OK' : 'Failed'}</Badge>
              </div>
              <p className="text-sm text-muted">
                Ran {formatDateTime(r.startedAt, tz)}
                {r.asOf !== r.startedAt ? ` (as of ${formatDateTime(r.asOf, tz)})` : ''}
              </p>
              {r.error ? <p className="text-sm text-danger">{r.error}</p> : null}
              <details>
                <summary className="cursor-pointer text-sm">Summary</summary>
                <pre className="mt-1 overflow-x-auto rounded bg-surface-2 p-2 text-xs">
                  {JSON.stringify(r.summary, null, 2)}
                </pre>
              </details>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}
