import { operations } from '@carebridge/app';
import { Badge, Card, EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { staffPage } from '@/server/page';

export default async function EpisodesPage() {
  const ctx = await staffPage('ops');
  const rows = await readOrForbidden(() => operations.listEpisodes(ctx));
  if (!rows) return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Episodes of Care"
        description="Review assigned episodes, agreements, and readiness for care."
      />
      {rows.length === 0 ? (
        <EmptyState title="No episodes in your queue" />
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li key={row.id}>
              <Card className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <Link className="font-semibold underline" href={'/ops/episodes/' + row.id}>
                    {row.name}
                  </Link>
                  <p className="text-sm text-muted">
                    {row.code}
                    {row.complexity ? ' · ' + row.complexity.toLowerCase() : ''}
                  </p>
                </div>
                <Badge tone={row.stage === 'ACTIVE' ? 'success' : 'info'}>
                  {row.stage.toLowerCase()}
                </Badge>
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
