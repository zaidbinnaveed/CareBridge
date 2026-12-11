import { channel, family, NotFoundError } from '@carebridge/app';
import { familyEpisodeId } from '@carebridge/domain/schemas';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FamilyAmountForm, FamilyCapDecision } from '@/components/family/family-actions';
import { FamilyConversation } from '@/components/family/family-conversation';
import { formatDateTime, formatLocalDate, formatMoney } from '@/lib/format';
import { familyPage } from '@/server/page';
import { isProduction } from '@/server/runtime';

export default async function FamilyEngagement({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await familyPage();
  const parsed = familyEpisodeId.safeParse((await params).id);
  if (!parsed.success) notFound();
  const id = parsed.data;
  const [data, messages] = await Promise.all([
    family.getEngagement(ctx, id),
    channel.getFamilyMessages(ctx, id),
  ]).catch((error: unknown) => {
    if (error instanceof NotFoundError) notFound();
    throw error;
  });
  const endpoint = '/api/family/episodes/' + id;
  const { timeZone, currency } = data;
  const money = (amount: number) => formatMoney(amount, currency);
  const when = (at: string) => formatDateTime(at, timeZone);
  const canDeposit =
    !isProduction && Boolean(currency) && ['CONTRACTED', 'ACTIVE', 'PAUSED'].includes(data.stage);
  const upcoming = data.schedule.filter((shift) => shift.endsAt > data.now);
  const past = data.schedule.filter((shift) => shift.endsAt <= data.now).reverse();

  function shifts(rows: typeof data.schedule) {
    return (
      <ul className="divide-y divide-border">
        {rows.map((shift) => (
          <li key={shift.id} className="py-2">
            <p>
              {when(shift.startsAt)} to {when(shift.endsAt)}
            </p>
            <p className="text-sm text-muted">
              {shift.firstName ?? 'Assignment pending'} · {shift.role}
            </p>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <Link href="/family" className="text-sm underline">
        Your care engagements
      </Link>
      <PageHeader title={data.name} description={data.code} />
      <Badge tone={data.stage === 'ACTIVE' ? 'success' : 'info'}>{data.stage.toLowerCase()}</Badge>
      <div className="grid items-start gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Care schedule</h2>
          {upcoming.length ? (
            shifts(upcoming)
          ) : (
            <p className="text-sm text-muted">No upcoming shifts.</p>
          )}
          {past.length > 0 && (
            <details>
              <summary className="cursor-pointer">Past shifts</summary>
              {shifts(past)}
            </details>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Agreements</h2>
          {data.documents.length === 0 && (
            <p className="text-sm text-muted">No agreements have been sent.</p>
          )}
          <ul className="divide-y divide-border">
            {data.documents.map((document) => (
              <li key={document.id} className="space-y-2 py-3">
                <p className="font-medium">
                  {document.title} {document.version}
                </p>
                <Badge>{document.status.toLowerCase()}</Badge>
                {document.terms && (
                  <p className="text-sm">
                    {document.terms.tier} · {document.terms.weeklyHours} hr/week ·{' '}
                    {formatMoney(document.terms.weeklyCents, document.terms.currency)} per week.
                    Weekly cap {formatMoney(document.terms.capCents, document.terms.currency)}.
                  </p>
                )}
                {!isProduction && document.signingEnvelopeId && (
                  <Link className="btn" href={'/dev/fake-esign/' + document.signingEnvelopeId}>
                    Review and sign {document.title.toLowerCase()}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Retainer wallet</h2>
          {data.wallet ? (
            <>
              <p className="text-xl font-semibold">{money(data.wallet.balanceCents)} available</p>
              <p className="text-sm text-muted">Funding target {money(data.wallet.targetCents)}</p>
              {canDeposit && currency && (
                <FamilyAmountForm endpoint={endpoint} action="deposit" currency={currency} />
              )}
              {data.wallet.entries.length > 0 && (
                <ul className="divide-y divide-border">
                  {data.wallet.entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-wrap justify-between gap-2 py-2 text-sm"
                    >
                      <span>
                        {entry.kind.toLowerCase()} · {when(entry.occurredAt)}
                      </span>
                      <span>{money(entry.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : (
            <p className="text-sm text-muted">The retainer opens once the agreement is signed.</p>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Weekly spending cap</h2>
          {data.nte.capCents === null ? (
            <p className="text-sm text-muted">No weekly cap yet.</p>
          ) : (
            <p>
              {money(data.nte.spentCents)} billed of {money(data.nte.capCents)} for the week of{' '}
              {formatLocalDate(data.nte.weekStart)}.
            </p>
          )}
          {data.requests.map((request) => (
            <div className="space-y-2 rounded-lg border border-border p-3" key={request.id}>
              <p>
                {money(request.previousCapCents)} to {money(request.proposedCapCents)}
              </p>
              <Badge>{request.status.toLowerCase()}</Badge>
              {request.status === 'PENDING' && data.stage !== 'CLOSED' && (
                <FamilyCapDecision endpoint={endpoint} requestId={request.id} />
              )}
            </div>
          ))}
        </Card>
        <Card className="space-y-3 md:col-span-2">
          <h2 className="text-lg font-semibold">Payments and invoices</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <section className="space-y-2">
              <h3 className="font-medium">Deposits</h3>
              {!data.payments.length && <p className="text-sm text-muted">No deposits yet.</p>}
              <ul className="space-y-2 text-sm">
                {data.payments.map((payment) => (
                  <li key={payment.id}>
                    {money(payment.amountCents)} · {payment.status.toLowerCase()}
                    {payment.receivedAt && ' · ' + when(payment.receivedAt)}
                  </li>
                ))}
              </ul>
            </section>
            <section className="space-y-2">
              <h3 className="font-medium">Invoices</h3>
              {!data.invoices.length && (
                <p className="text-sm text-muted">No issued invoices yet.</p>
              )}
              <ul className="space-y-2 text-sm">
                {data.invoices.map((invoice) => (
                  <li key={invoice.id}>
                    <p>
                      {invoice.invoiceNumber} · {money(invoice.totalCents)} ·{' '}
                      {invoice.status.toLowerCase()}
                    </p>
                    <p className="text-muted">
                      {formatLocalDate(invoice.start)} to {formatLocalDate(invoice.end)}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </Card>
        <div className="md:col-span-2">
          <FamilyConversation
            id={id}
            timeZone={timeZone}
            messages={messages}
            endpoint={data.stage === 'CLOSED' ? null : endpoint + '/messages'}
          />
        </div>
      </div>
    </>
  );
}
