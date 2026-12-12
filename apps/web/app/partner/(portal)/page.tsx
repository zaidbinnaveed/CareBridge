import { partners } from '@carebridge/app';
import {
  PARTNER_TIERS,
  REFERRAL_MILESTONES,
  REFERRAL_OUTCOMES,
  partnerTier,
} from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { SecuritySettings } from '@/components/nurse/security-settings';
import { ReferralForm } from '@/components/partner/referral-form';
import { partnerPage } from '@/server/page';

export default async function PartnerDashboard() {
  const data = await partners.dashboard(await partnerPage());
  const tier = partnerTier(data.points);
  const next = PARTNER_TIERS.find((level) => level.minimum > data.points);
  return (
    <>
      <PageHeader title="Referrals" description={data.organization} />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Submit a referral</h2>
          <p className="text-sm text-muted">
            Provide the member’s initials and callback details for someone who has agreed to be
            contacted.
          </p>
          <ReferralForm />
        </Card>
        <Card className="partner-program space-y-3">
          <h2 className="text-lg font-semibold">Partner program</h2>
          <p className="text-3xl font-semibold">{data.points} points</p>
          <Badge tone="info">{tier.label}</Badge>
          {next && (
            <p className="text-sm text-muted">
              {next.minimum - data.points} points to {next.label}
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 text-sm">
            {PARTNER_TIERS.map((level) => (
              <div key={level.id}>
                <dt className="font-medium">{level.label}</dt>
                <dd className="text-muted">{level.minimum} points</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
      <section className="space-y-3" aria-labelledby="submitted">
        <h2 id="submitted" className="text-lg font-semibold">
          Submitted referrals
        </h2>
        {data.referrals.length === 0 ? (
          <EmptyState title="No referrals yet" />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {data.referrals.map((referral) => (
              <li key={referral.code}>
                <Card className="space-y-2">
                  <Link
                    className="font-semibold underline"
                    href={'/partner/referrals/' + referral.code}
                  >
                    {referral.code}
                  </Link>
                  <p className="text-sm">{referral.initials ?? 'Initials unavailable'}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="info">{REFERRAL_MILESTONES[referral.milestone]}</Badge>
                    <span className="text-sm text-muted">
                      {REFERRAL_OUTCOMES[referral.outcome]}
                    </span>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
      <details>
        <summary className="cursor-pointer font-medium">Account security</summary>
        <div className="mt-3">
          <SecuritySettings kind="partner" devices={[]} />
        </div>
      </details>
    </>
  );
}
