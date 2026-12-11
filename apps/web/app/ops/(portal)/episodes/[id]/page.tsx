import { channel, family, operations } from '@carebridge/app';
import { can } from '@carebridge/domain';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { FamilyAmountForm, FamilyProvision } from '@/components/family/family-actions';
import { FamilyConversation } from '@/components/family/family-conversation';
import {
  AssessmentForm,
  EpisodeButton,
  QuoteForm,
  StaffChannelForm,
} from '@/components/staff/episode-actions';
import { formatDateTime, formatMoney } from '@/lib/format';
import { staffPage } from '@/server/page';
import { isProduction } from '@/server/runtime';
import { NotFoundError } from '@carebridge/app';

export default async function EpisodeDetails({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await staffPage('ops');
  const data = await readOrForbidden(() => operations.getEpisode(ctx, id)).catch(
    (error: unknown) => {
      if (error instanceof NotFoundError) notFound();
      throw error;
    },
  );
  if (!data) return <NoAccess />;
  const latest = data.quoteVersions[0];
  const pendingAgreement = data.agreements.some((agreement) =>
    ['SENT', 'VIEWED'].includes(agreement.status),
  );
  const pendingOrder = data.changeOrders.some((order) => ['SENT', 'VIEWED'].includes(order.status));
  const active = data.stage === 'ACTIVE';
  const channelOpen = active || data.stage === 'PAUSED';
  const discussion = channelOpen
    ? await readOrForbidden(() => channel.getStaffChannel(ctx, id))
    : null;
  const currency = data.rateSheet?.lines.currency ?? data.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  const familyEndpoint = '/api/staff/operations/family/' + id;
  const familyAccess = data.canManage && data.managed ? await family.staffOverview(ctx, id) : null;
  const familyMessages = familyAccess?.provisioned
    ? await channel.getFamilyMessages(ctx, id)
    : null;
  const previous = latest
    ? {
        tier: latest.lines.tier,
        weeklyHours: latest.lines.weeklyHours,
        capCents: latest.weeklyNteCents,
      }
    : undefined;

  return (
    <>
      <Link href="/ops/episodes" className="text-sm underline">
        All episodes
      </Link>
      <PageHeader title={data.name} description={data.code} />
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Intake and assessment</h2>
          <Badge tone={active ? 'success' : 'info'}>{data.stage.toLowerCase()}</Badge>
          <p>{data.address}</p>
          <p>RN assessment {data.assessmentComplete ? 'complete' : 'pending'}</p>
          {data.assessedAt && (
            <p className="text-sm text-muted">
              Recorded externally {formatDateTime(data.assessedAt.toISOString(), data.timeZone)}
            </p>
          )}
          <p>Complexity band {data.complexity?.toLowerCase() ?? 'unassigned'}</p>
          {data.managed && data.canManage && data.stage === 'DISCOVERY' && (
            <AssessmentForm id={id} bands={data.bands} current={data.complexity} />
          )}
          {!isProduction && data.canManage && data.managed && data.stage !== 'CLOSED' && (
            <Link className="text-sm underline" href={'/ops/episodes/' + id + '/simulation'}>
              Open vendor simulator
            </Link>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Readiness and staffing</h2>
          {data.managed && (
            <>
              <p>Agreement {data.funding.agreementSigned ? 'signed' : 'pending'}</p>
              <p>External care plan {data.carePlanCreated ? 'created' : 'pending'}</p>
              <p>Payment method {data.funding.paymentMethodVerified ? 'verified' : 'pending'}</p>
              <p>
                Retainer {money(data.funding.retainerBalanceCents)} of{' '}
                {money(data.funding.retainerTargetCents)}
              </p>
              {data.stage === 'CONTRACTED' && data.activationBlockers.length > 0 && (
                <ul className="list-disc pl-5 text-sm">
                  {data.activationBlockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              )}
              {data.canManage && (
                <div className="flex flex-wrap gap-2">
                  {data.stage === 'CONTRACTED' && (
                    <EpisodeButton id={id} action="activate">
                      Activate episode
                    </EpisodeButton>
                  )}
                  {active && (
                    <EpisodeButton id={id} action="pause">
                      Pause episode
                    </EpisodeButton>
                  )}
                  {data.stage === 'PAUSED' && (
                    <EpisodeButton id={id} action="resume">
                      Resume episode
                    </EpisodeButton>
                  )}
                  {channelOpen && (
                    <EpisodeButton id={id} action="close">
                      Close episode
                    </EpisodeButton>
                  )}
                </div>
              )}
            </>
          )}
          {active && (
            <Link className="btn" href={'/ops/shifts?episode=' + id}>
              Staff this episode
            </Link>
          )}
        </Card>
        {data.managed && (
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">Quotes and agreements</h2>
            {data.quoteVersions.length === 0 && (
              <p className="text-sm text-muted">No quote versions yet.</p>
            )}
            <ul className="space-y-2">
              {data.quoteVersions.map((quote) => (
                <li key={quote.version}>
                  <strong>Version {quote.version}</strong> · {quote.lines.tier} ·{' '}
                  {quote.lines.weeklyHours} h/week ?{' '}
                  {formatMoney(quote.lines.weeklyCents, quote.lines.currency)} per week
                  <p className="text-sm text-muted">
                    NTE {formatMoney(quote.weeklyNteCents, quote.lines.currency)} · Metered add-on
                    quantity {quote.lines.meteredQuantity}
                  </p>
                </li>
              ))}
            </ul>
            {data.agreements.map((agreement) => (
              <p key={agreement.documentVersion}>
                Agreement {agreement.documentVersion} · {agreement.status.toLowerCase()}
              </p>
            ))}
            {data.canManage &&
              data.assessmentComplete &&
              ['DISCOVERY', 'QUOTED'].includes(data.stage) &&
              !pendingAgreement &&
              currency && (
                <QuoteForm id={id} currency={currency} change={false} previous={previous} />
              )}
            {data.canManage &&
              latest &&
              !latest.sentAt &&
              !pendingAgreement &&
              ['DISCOVERY', 'QUOTED'].includes(data.stage) && (
                <EpisodeButton id={id} action="send">
                  Send agreement
                </EpisodeButton>
              )}
          </Card>
        )}
        {data.rateSheet && (
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">Locked rates and weekly cap</h2>
            <p>
              {data.rateSheet.lines.tier} · {money(data.rateSheet.lines.hourlyCents)} per hour
            </p>
            <p>
              Weekly spend {money(data.nte.spentCents)} of{' '}
              {data.nte.capCents === null ? 'pending' : money(data.nte.capCents)}
            </p>
            {(data.nte.thresholdReached || data.nte.thresholdAlerted) && (
              <Badge tone="warning">Weekly NTE alert threshold reached</Badge>
            )}
            {data.changeOrders.map((order) => (
              <p key={order.summary}>
                Change order {order.summary} · {order.status.toLowerCase()}
              </p>
            ))}
            {data.canManage &&
              !pendingOrder &&
              currency &&
              ['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(data.stage) && (
                <details className="space-y-3">
                  <summary className="cursor-pointer">Propose a signed change order</summary>
                  <QuoteForm id={id} currency={currency} change previous={previous} />
                </details>
              )}
          </Card>
        )}
        {discussion && (
          <Card className="space-y-3 md:col-span-2">
            <h2 className="text-lg font-semibold">Episode channel</h2>
            {discussion.messages.length === 0 ? (
              <p className="text-sm text-muted">No operational messages yet.</p>
            ) : (
              <ul className="space-y-2">
                {discussion.messages.map((message) => (
                  <li key={message.id}>
                    <p>{message.body}</p>
                  </li>
                ))}
              </ul>
            )}
            {can(ctx.principal.actor, 'channel.post', { coordinatorId: data.coordinatorId }) && (
              <StaffChannelForm id={id} />
            )}
          </Card>
        )}
        {familyAccess && (
          <Card className="space-y-3">
            <h2 className="text-lg font-semibold">Family access</h2>
            {familyAccess.provisioned ? (
              <p>Account provisioned for {familyAccess.email}.</p>
            ) : data.stage !== 'CLOSED' && familyAccess.email ? (
              <>
                <p>Primary payer email {familyAccess.email}</p>
                <FamilyProvision endpoint={familyEndpoint} />
              </>
            ) : (
              <p>No family account is linked.</p>
            )}
            {familyAccess.provisioned && currency && data.rateSheet && data.stage !== 'CLOSED' && (
              <FamilyAmountForm
                endpoint={familyEndpoint}
                action="requestIncrease"
                currency={currency}
              />
            )}
            {familyAccess.requests.map((request) => (
              <p key={request.id}>
                Weekly cap request {money(request.proposedCapCents)} ·{' '}
                {request.status.toLowerCase()}
              </p>
            ))}
          </Card>
        )}
        {familyMessages && (
          <FamilyConversation
            id={id}
            timeZone={data.timeZone}
            messages={familyMessages}
            endpoint={data.stage === 'CLOSED' ? null : familyEndpoint + '/messages'}
          />
        )}
      </div>
    </>
  );
}
