import { onboarding } from '@carebridge/app';
import { Alert, Badge, Card, PageHeader, buttonClass } from '@carebridge/ui';
import Link from 'next/link';
import { CREDENTIAL_STATUS, CREDENTIAL_TYPE, NURSE_STAGE, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Status | CareBridge Nurse' };

/**
 * Screen 12: Bench Hold / Inactive explained (N-2.4): new assignments are
 * blocked, and an expired credential needs full re-credentialing (all four,
 * not just a new upload of the expired one).
 */
export default async function StatusPage() {
  const ctx = await nursePage();
  const [me, credentials] = await Promise.all([
    onboarding.getMe(ctx),
    onboarding.listMyCredentials(ctx),
  ]);
  const stage = labelOf(NURSE_STAGE, me.stage);
  const expiredOne = credentials.some((c) => c.status === 'EXPIRED');
  return (
    <div className="space-y-4">
      <PageHeader title="Your status" actions={<Badge tone={stage.tone}>{stage.label}</Badge>} />
      {me.hold === null ? (
        <Alert tone="success" title="No hold">
          {me.stage === 'BENCH_APPROVED'
            ? 'You are on the bench and can be assigned to shifts.'
            : 'You are not on hold. Finish onboarding to join the bench.'}
        </Alert>
      ) : (
        <>
          <Alert tone="warning" title={me.hold.stage === 'BENCH_HOLD' ? 'Bench Hold' : 'Inactive'}>
            <p>
              New assignments are blocked while you are{' '}
              {me.hold.stage === 'BENCH_HOLD' ? 'on Bench Hold' : 'Inactive'}.
            </p>
            {me.hold.reason ? <p className="mt-1">Reason: {me.hold.reason}</p> : null}
          </Alert>
          {me.hold.stage === 'BENCH_HOLD' ? (
            <Card className="status-guidance" aria-labelledby="next-steps">
              <h2 id="next-steps" className="text-lg font-semibold">
                What happens next
              </h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">
                <li>
                  A shift you are already working may finish; future shifts have been released.
                </li>
                {expiredOne || me.hold.reason?.toLowerCase().includes('expired') ? (
                  <li>
                    An expired credential needs <strong>full re-credentialing</strong>: all four
                    credentials must be verified again, not just a new upload of the expired one.
                  </li>
                ) : (
                  <li>An executive will lift the hold once the reason is resolved.</li>
                )}
              </ul>
              <ul className="mt-3 flex flex-wrap gap-2">
                {credentials.map((c) => {
                  const s = labelOf(CREDENTIAL_STATUS, c.status);
                  return (
                    <li key={c.type}>
                      <Badge tone={s.tone}>
                        {CREDENTIAL_TYPE[c.type]}: {s.label}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
              <Link href="/nurse/credentials" className={`${buttonClass('primary')} mt-3`}>
                Go to credentials
              </Link>
            </Card>
          ) : (
            <Card>
              <p>Contact the CareBridge office if you would like to be reactivated.</p>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
