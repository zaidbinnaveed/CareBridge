import { family } from '@carebridge/app';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { SecuritySettings } from '@/components/nurse/security-settings';
import { familyPage } from '@/server/page';

export default async function FamilyPortalPage() {
  const engagements = await family.listEngagements(await familyPage());
  return (
    <>
      <PageHeader
        title="Your care"
        description="View and manage your household’s care engagements."
      />
      {engagements.length ? (
        <ul className="grid gap-3 sm:grid-cols-2">
          {engagements.map((item) => (
            <li key={item.id}>
              <Card className="family-engagement-card space-y-2">
                <Link className="font-semibold underline" href={'/family/episodes/' + item.id}>
                  {item.name}
                </Link>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-muted">{item.code}</span>
                  <Badge tone={item.stage === 'ACTIVE' ? 'success' : 'info'}>
                    {item.stage.toLowerCase()}
                  </Badge>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : (
        <Card>No care engagements are linked to your household yet.</Card>
      )}
      <details>
        <summary className="cursor-pointer font-medium">Account security</summary>
        <div className="mt-3">
          <SecuritySettings kind="family" devices={[]} />
        </div>
      </details>
    </>
  );
}
