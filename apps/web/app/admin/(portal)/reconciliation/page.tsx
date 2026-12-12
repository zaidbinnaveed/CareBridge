import { management } from '@carebridge/app';
import { atNteThreshold, can } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader, Stat } from '@carebridge/ui';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { PrepareWeek, ReviewWeek } from '@/components/staff/reconciliation-actions';
import { formatMoney } from '@/lib/format';
import { staffPage } from '@/server/page';

export default async function ReconciliationPage() {
  const ctx = await staffPage('admin');
  const rows = await readOrForbidden(() => management.listReconciliations(ctx));
  if (!rows) return <NoAccess />;
  const prepare = can(ctx.principal.actor, 'reconciliation.prepare', {});
  const approve = can(ctx.principal.actor, 'reconciliation.approve', {});
  return (
    <>
      <PageHeader
        title="Weekly reconciliation"
        description="Review the Monday to Sunday care week before posting invoices and retainer drawdowns."
      />
      {prepare && (
        <Card className="finance-card mb-4">
          <PrepareWeek date={await management.previousPeriod(ctx)} />
        </Card>
      )}
      {rows.length === 0 ? (
        <EmptyState title="No reconciliation drafts yet" />
      ) : (
        <div className="space-y-4">
          {rows.map((week) => {
            const summary = week.summary;
            const total = summary?.episodes.reduce((sum, row) => sum + row.proposedCents, 0) ?? 0;
            const blocked = Boolean(summary?.episodes.some((row) => row.blockers.length > 0));
            const money = (amount: number) => formatMoney(amount, summary?.currency ?? null);
            const canReview = approve && ['DRAFT', 'SUBMITTED'].includes(week.status);
            return (
              <Card key={week.id} aria-label={'Week of ' + week.start} className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">
                    {week.start} to {week.end}
                  </h2>
                  <Badge
                    tone={week.status === 'APPROVED' ? 'success' : blocked ? 'warning' : 'info'}
                  >
                    {week.status.toLowerCase()}
                  </Badge>
                </div>
                {week.reviewer && <p>Approved by {week.reviewer}</p>}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Stat label="Family invoices" value={money(total)} />
                  <Stat
                    label="Prepared contractor payouts"
                    value={money(summary?.contractorPayoutCents ?? 0)}
                  />
                  <Stat label="Non-commercial shifts" value={summary?.excludedShifts ?? 0} />
                </div>
                {summary?.episodes.map((row) => {
                  const projected = row.spentCents + row.proposedCents;
                  return (
                    <section key={row.episodeId} className="space-y-2 border-t border-border pt-3">
                      <h3 className="font-semibold">{row.episodeCode}</h3>
                      <p>
                        Proposed {money(row.proposedCents)}. Retainer before approval{' '}
                        {money(row.retainerBalanceCents)}.
                      </p>
                      {row.capCents !== null && (
                        <p>
                          Weekly utilization {money(projected)} of {money(row.capCents)}.
                          {atNteThreshold(projected, row.capCents, row.thresholdPct) && (
                            <strong> {row.thresholdPct}% NTE threshold reached.</strong>
                          )}
                        </p>
                      )}
                      {row.blockers.length > 0 && (
                        <ul className="list-disc pl-6 text-danger">
                          {row.blockers.map((reason, index) => (
                            <li key={reason + index}>{reason}</li>
                          ))}
                        </ul>
                      )}
                      {row.lines.length > 0 && (
                        <details>
                          <summary className="cursor-pointer">
                            Signed rates and approved hours
                          </summary>
                          <ul className="list-disc pl-6">
                            {row.lines.map((line) => (
                              <li key={line.shiftId}>
                                {line.minutes} min at {money(line.hourlyCents)} per hour:{' '}
                                {money(line.totalCents)}
                              </li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </section>
                  );
                })}
                {canReview && (
                  <ReviewWeek id={week.id} approveEnabled={!blocked && summary !== null} />
                )}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
