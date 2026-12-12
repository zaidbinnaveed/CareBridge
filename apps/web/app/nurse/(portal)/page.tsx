import { onboarding, payouts, shifts, timesheets } from '@carebridge/app';
import { Alert, Badge, Card, EmptyState, Progress, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { ArchitecturalGrid, ConnectionPaths } from '@/components/v3/brand';
import { WorkspaceIcon } from '@/components/workspace-icon';
import { ShiftCard } from '@/components/nurse/shift-card';
import { formatDate, formatMoney, formatTime, localDateOf } from '@/lib/format';
import {
  CREDENTIAL_TYPE,
  NURSE_STAGE,
  PAYOUT_STATUS,
  TIMESHEET_STATUS,
  labelOf,
} from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Home | CareBridge Nurse' };

/** Screen 3: today's shift with the clock button, and alerts (N-2.3, N-3.1). */
export default async function NurseHomePage() {
  const ctx = await nursePage();
  const [me, upcoming, alerts, enrollment, timesheetList, paymentHistory] = await Promise.all([
    onboarding.getMe(ctx),
    shifts.listMyShifts(ctx, 'upcoming'),
    onboarding.getAlerts(ctx),
    onboarding.getOnboarding(ctx),
    timesheets.listMyTimesheets(ctx),
    payouts.listMyPayouts(ctx),
  ]);
  const now = ctx.now();
  const current =
    upcoming.find((s) => s.status === 'IN_PROGRESS') ??
    upcoming.find((s) => localDateOf(s.startsAt, s.timeZone) === localDateOf(now, s.timeZone)) ??
    null;
  const later = upcoming.filter((s) => s.id !== current?.id).slice(0, 3);
  const stage = labelOf(NURSE_STAGE, me.stage);
  const completed = enrollment.steps.filter((step) => step.status === 'DONE').length;
  const recentTimesheet = timesheetList[0];
  const lastPayment = paymentHistory.payouts[0];

  return (
    <div className="nurse-home space-y-6">
      <div className="cb-page-heading flex flex-wrap items-center justify-between gap-2">
        <h1 className="cb-page-title font-bold">Hello, {me.displayName}</h1>
        <Badge tone={stage.tone}>{stage.label}</Badge>
      </div>

      {me.stage !== 'BENCH_APPROVED' && me.stage !== 'BENCH_HOLD' && me.stage !== 'INACTIVE' ? (
        <Alert tone="info" title="Finish getting set up">
          <Link className="font-semibold underline" href="/nurse/onboarding">
            Open your onboarding checklist
          </Link>
        </Alert>
      ) : null}

      <div className="dashboard-grid">
        <Card aria-labelledby="today-heading" className="shift-spotlight">
          <ArchitecturalGrid />
          <ConnectionPaths />
          <div className="workspace-feature-icon">
            <WorkspaceIcon name="calendar" />
          </div>
          <h2 id="today-heading" className="text-lg font-semibold">
            {current || !later[0] ? 'Today’s shift' : 'Next scheduled shift'}
          </h2>
          {current ? (
            <div className="mt-2 space-y-3">
              <p>
                <span className="font-semibold">
                  {formatDate(current.startsAt, current.timeZone)}
                </span>
                , {formatTime(current.startsAt, current.timeZone)} to{' '}
                {formatTime(current.endsAt, current.timeZone)}
              </p>
              <p>
                {current.patient.label} · {current.city}
              </p>
              <div className="flex flex-wrap gap-2">
                <Link className={buttonClass('primary')} href={`/nurse/shifts/${current.id}/clock`}>
                  {current.status === 'IN_PROGRESS' ? 'Clock out' : 'Clock in'}
                </Link>
                <Link className={buttonClass('secondary')} href={`/nurse/shifts/${current.id}`}>
                  Shift details
                </Link>
              </div>
            </div>
          ) : later[0] ? (
            <div className="mt-2 space-y-3">
              <p>
                {formatDate(later[0].startsAt, later[0].timeZone)} &middot;{' '}
                {formatTime(later[0].startsAt, later[0].timeZone)}
              </p>
              <Link className={buttonClass('secondary')} href={`/nurse/shifts/${later[0].id}`}>
                Shift details
              </Link>
            </div>
          ) : (
            <div className="mt-3 space-y-3">
              <p>No shift today.</p>
              <Link
                href="/nurse/schedule"
                className="inline-flex min-h-11 items-center gap-2 font-semibold underline"
              >
                Open schedule <WorkspaceIcon name="arrow" />
              </Link>
            </div>
          )}
        </Card>
        <Card aria-labelledby="stage-heading" className="space-y-3">
          <div className="workspace-feature-icon">
            <WorkspaceIcon name="tasks" />
          </div>
          <h2 id="stage-heading" className="text-lg font-semibold">
            Onboarding progress
          </h2>
          <p className="metric-number">
            {completed}{' '}
            <span className="text-base text-muted">of {enrollment.steps.length} complete</span>
          </p>
          <Progress value={completed} max={enrollment.steps.length} label="Onboarding progress" />
          <Link
            className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline"
            href="/nurse/onboarding"
          >
            Review checklist <WorkspaceIcon name="arrow" />
          </Link>
        </Card>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Card aria-label="Latest timesheet" className="space-y-2">
          <h2 className="font-semibold">Latest timesheet</h2>
          {recentTimesheet ? (
            <Badge tone={labelOf(TIMESHEET_STATUS, recentTimesheet.status).tone}>
              {labelOf(TIMESHEET_STATUS, recentTimesheet.status).label}
            </Badge>
          ) : (
            <p className="text-sm text-muted">No timesheets yet.</p>
          )}
          <Link
            className="block w-fit text-sm font-semibold text-primary underline"
            href="/nurse/timesheets"
          >
            View timesheets
          </Link>
        </Card>
        <Card aria-label="Latest payment" className="space-y-2">
          <h2 className="font-semibold">Latest payment</h2>
          {lastPayment ? (
            <p>
              {formatMoney(lastPayment.totalCents, paymentHistory.currency)} ·{' '}
              {labelOf(PAYOUT_STATUS, lastPayment.status).label}
            </p>
          ) : (
            <p className="text-sm text-muted">No payments yet.</p>
          )}
          <Link
            className="block w-fit text-sm font-semibold text-primary underline"
            href="/nurse/payments"
          >
            View payments
          </Link>
        </Card>
      </div>

      <section aria-labelledby="alerts-heading" className="space-y-2">
        <h2 id="alerts-heading" className="text-lg font-semibold">
          Alerts
        </h2>
        {alerts.length === 0 ? <p className="text-muted">Nothing needs your attention.</p> : null}
        {alerts.map((a, i) => (
          <Alert
            key={i}
            tone={
              a.kind === 'CREDENTIAL_EXPIRING'
                ? 'warning'
                : a.kind === 'TAX_FORMS_INCOMPLETE'
                  ? 'info'
                  : 'danger'
            }
          >
            {a.kind === 'CREDENTIAL_EXPIRING' ? (
              <>
                Your {CREDENTIAL_TYPE[a.credentialType]} expires on {a.expiresOn} ({a.threshold}-day
                reminder).{' '}
                <Link className="font-semibold underline" href="/nurse/credentials">
                  Upload a renewal
                </Link>
              </>
            ) : (
              a.message
            )}
          </Alert>
        ))}
      </section>

      <section aria-labelledby="next-heading" className="space-y-2">
        <div className="flex items-center justify-between">
          <h2 id="next-heading" className="text-lg font-semibold">
            Coming up
          </h2>
          <Link href="/nurse/schedule" className="font-medium text-primary underline">
            Full schedule
          </Link>
        </div>
        {later.length <= (current ? 0 : 1) ? (
          <EmptyState title="No other shifts scheduled." />
        ) : null}
        <ul className="space-y-2">
          {(current ? later : later.slice(1)).map((s) => (
            <ShiftCard key={s.id} shift={s} />
          ))}
        </ul>
      </section>
    </div>
  );
}
