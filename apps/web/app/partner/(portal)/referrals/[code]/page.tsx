import { NotFoundError, partners } from '@carebridge/app';
import { REFERRAL_MILESTONES, REFERRAL_OUTCOMES } from '@carebridge/domain';
import { Card, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { partnerPage } from '@/server/page';

export default async function ReferralPage({ params }: { params: Promise<{ code: string }> }) {
  const context = await partnerPage();
  const { code } = await params;
  const referral = await partners.referralDetail(context, code).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  return (
    <>
      <Link className="underline" href="/partner">
        All referrals
      </Link>
      <PageHeader title={referral.code} />
      <Card>
        <dl className="grid gap-4 sm:grid-cols-3">
          <div>
            <dt className="font-semibold">Member initials</dt>
            <dd>{referral.initials ?? 'Unavailable'}</dd>
          </div>
          <div>
            <dt className="font-semibold">Milestone</dt>
            <dd>{REFERRAL_MILESTONES[referral.milestone]}</dd>
          </div>
          <div>
            <dt className="font-semibold">Outcome</dt>
            <dd>{REFERRAL_OUTCOMES[referral.outcome]}</dd>
          </div>
        </dl>
      </Card>
    </>
  );
}
