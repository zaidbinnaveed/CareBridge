import { onboarding, shifts } from '@carebridge/app';
import { Alert, Badge, Card, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { ShiftCard } from '@/components/nurse/shift-card';
import { formatDate, formatTime, localDateOf } from '@/lib/format';
import { CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Home | CareBridge Nurse' };

/** Screen 3: today's shift with the clock button, and alerts (N-2.3, N-3.1). */
export default async function NurseHomePage() {
  const ctx = await nursePage();
  const [me, upcoming, alerts] = await Promise.all([
    onboarding.getMe(ctx),
    shifts.listMyShifts(ctx, 'upcoming'),
    onboarding.getAlerts(ctx),
  ]);
  const now = ctx.now();
  const current =
    upcoming.find((s) => s.status === 'IN_PROGRESS') ??
    upcoming.find((s) => localDateOf(s.startsAt, s.timeZone) === localDateOf(now, s.timeZone)) ??
    null;
  const later = upcoming.filter((s) => s.id !== current?.id).slice(0, 3);
  const stage = labelOf(NURSE_STAGE, me.stage);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Hello, {me.displayName}</h1>
        <Badge tone={stage.tone}>{stage.label}</Badge>
      </div>

      {me.stage !== 'BENCH_APPROVED' && me.stage !== 'BENCH_HOLD' && me.stage !== 'INACTIVE' ? (
        <Alert tone="info" title="Finish getting set up">
          <Link className="font-semibold underline" href="/nurse/onboarding">
            Open your onboarding checklist
          </Link>
        </Alert>
      ) : null}

      <Card aria-labelledby="today-heading">
        <h2 id="today-heading" className="text-lg font-semibold">
          Today’s shift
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
        ) : (
          <p className="mt-2 text-muted">No shift today.</p>
        )}
      </Card>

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
        {later.length === 0 ? <p className="text-muted">No other shifts scheduled.</p> : null}
        <ul className="space-y-2">
          {later.map((s) => (
            <ShiftCard key={s.id} shift={s} />
          ))}
        </ul>
      </section>
    </div>
  );
}
