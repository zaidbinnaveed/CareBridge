import { operations } from '@carebridge/app';
import { can } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { CloseLeadForm, LeadIntake, NewLeadForm } from '@/components/staff/lead-actions';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';

const LEAD_STATUS = {
  NEW: 'Awaiting callback',
  IN_PROGRESS: 'Callback recorded',
  CONVERTED: 'Intake complete',
  CLOSED_LOST: 'Enquiry closed',
};

export default async function LeadsPage() {
  const ctx = await staffPage('ops');
  const rows = await readOrForbidden(() => operations.listLeads(ctx));
  if (!rows) return <NoAccess />;
  const canWork = can(ctx.principal.actor, 'lead.work', {});
  const canViewAssigned = can(ctx.principal.actor, 'quote.view', {
    coordinatorId: ctx.principal.staffUserId,
  });
  const { settings } = await staffSettings(ctx);
  const coordinators = canWork ? await operations.coordinatorOptions(ctx) : [];
  const time = (date: Date) => formatDateTime(date.toISOString(), settings.businessTimeZone);
  return (
    <>
      <PageHeader
        title="Leads"
        description="Track callbacks, screen enquiries, and assign new episodes."
      />
      {canWork && (
        <Card className="ops-banner mb-4 space-y-3">
          <h2 className="text-lg font-semibold">New enquiry</h2>
          <NewLeadForm />
        </Card>
      )}
      {rows.length === 0 ? (
        <EmptyState title="No leads in your queue" />
      ) : (
        <ul className="space-y-3">
          {rows.map((lead) => (
            <li key={lead.id}>
              <Card className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-lg font-semibold">{lead.contactName}</h2>
                  <Badge tone={lead.overdue ? 'warning' : 'info'}>
                    {lead.overdue ? 'Callback overdue' : LEAD_STATUS[lead.status]}
                  </Badge>
                </div>
                <p className="text-sm text-muted">
                  {[lead.source.toLowerCase(), lead.postalCode, lead.referralCode]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                <p className="text-sm">
                  {[lead.contactPhone, lead.contactEmail].filter(Boolean).join(' · ')}
                </p>
                {lead.callbackDueAt && (
                  <p className="text-sm">Callback due {time(lead.callbackDueAt)}</p>
                )}
                {lead.firstContactedAt && (
                  <p className="text-sm">
                    First contact {time(lead.firstContactedAt)}
                    {lead.callbackMetSla === false && ' (after deadline)'}
                  </p>
                )}
                {lead.episodeId && canViewAssigned && (
                  <Link className="btn" href={'/ops/episodes/' + lead.episodeId}>
                    Open episode
                  </Link>
                )}
                {canWork && !lead.episodeId && lead.status !== 'CLOSED_LOST' && (
                  <>
                    <LeadIntake
                      id={lead.id}
                      contacted={Boolean(lead.firstContactedAt)}
                      contactEmail={lead.contactEmail}
                      coordinators={coordinators}
                    />
                    <CloseLeadForm id={lead.id} />
                  </>
                )}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
