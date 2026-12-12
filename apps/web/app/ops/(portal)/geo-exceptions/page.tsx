import { shifts } from '@carebridge/app';
import { Badge, Card, EmptyState, PageHeader, Stat } from '@carebridge/ui';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { GeoReviewButtons } from '@/components/staff/geo-review-buttons';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';

export default async function OpsGeoExceptionsPage() {
  const ctx = await staffPage('ops');
  const all = await readOrForbidden(() => shifts.listGeoExceptions(ctx));
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  const canReview = ctx.principal.actor.roles.includes('CARE_COORDINATOR');
  if (all === null) {
    return (
      <>
        <PageHeader title="Geolocation exceptions" />
        <NoAccess />
      </>
    );
  }
  const pending = all.filter((g) => g.status === 'PENDING');
  const reviewed = all.filter((g) => g.status !== 'PENDING').reverse();
  const kind = (k: string) => (k === 'IN' ? 'Clock-in' : 'Clock-out');

  return (
    <>
      <PageHeader
        title="Geolocation exceptions"
        description="GPS drift blocked a valid clock event; approving records the clock event."
      />
      <div className="space-y-6">
        <section aria-labelledby="pending-heading" className="space-y-3">
          <h2 id="pending-heading" className="text-xl font-semibold">
            Pending
          </h2>
          {pending.length === 0 ? (
            <EmptyState title="Nothing to review" />
          ) : (
            <ul className="space-y-3">
              {pending.map((g) => (
                <li key={g.id}>
                  <Card
                    aria-label={`Geolocation exception: ${g.nurse.displayName}`}
                    className="space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <h3 className="text-lg font-semibold">
                        {g.nurse.displayName} · {g.episodeCode}
                      </h3>
                      <Badge tone="warning">{kind(g.kind)}</Badge>
                    </div>
                    <dl className="grid grid-cols-2 gap-2">
                      <Stat label="Distance from address" value={`${g.distanceM} m`} />
                      <Stat label="Requested" value={formatDateTime(g.requestedAt, tz)} />
                    </dl>
                    <p className="text-sm">Reason: {g.reason}</p>
                    {canReview ? <GeoReviewButtons id={g.id} /> : null}
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="reviewed-heading" className="space-y-3">
          <h2 id="reviewed-heading" className="text-xl font-semibold">
            Reviewed
          </h2>
          {reviewed.length === 0 ? (
            <p className="text-muted">None yet.</p>
          ) : (
            <ul className="space-y-2">
              {reviewed.map((g) => (
                <li key={g.id}>
                  <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
                    <span>
                      {g.nurse.displayName} · {kind(g.kind)} · {g.distanceM} m ·{' '}
                      {formatDateTime(g.requestedAt, tz)}
                    </span>
                    <Badge tone={g.status === 'APPROVED' ? 'success' : 'danger'}>
                      {g.status === 'APPROVED' ? 'Approved' : 'Rejected'}
                    </Badge>
                  </Card>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
