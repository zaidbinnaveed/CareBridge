import { payouts } from '@carebridge/app';
import { Alert, Badge, Card, EmptyState, PageHeader, buttonClass } from '@carebridge/ui';
import { FinancialSummary } from '@/components/v3/operations-components';
import { formatLocalDate, formatMoney } from '@/lib/format';
import { PAYOUT_STATUS, labelOf } from '@/lib/labels';
import { nursePage } from '@/server/page';

export const metadata = { title: 'Payments | CareBridge Nurse' };

/**
 * Screen 10: own payout history, held reasons in plain language, remittance
 * PDF per pay period (N-6.1 to N-6.3). Viewing this page is audited.
 */
export default async function PaymentsPage() {
  const ctx = await nursePage();
  const { currency, payouts: list } = await payouts.listMyPayouts(ctx);
  const latest = list[0];
  return (
    <div className="space-y-4">
      <PageHeader title="Payments" description="One payment per Monday to Sunday pay period." />
      <FinancialSummary labelledBy="latest-payment">
        <h2 id="latest-payment">Latest payout</h2>
        <strong data-financial-value>
          {latest ? formatMoney(latest.totalCents, currency) : 'No payout recorded'}
        </strong>
        {latest && (
          <footer>
            {formatLocalDate(latest.periodStart)} to {formatLocalDate(latest.periodEnd)} &middot;{' '}
            {labelOf(PAYOUT_STATUS, latest.status).label}
          </footer>
        )}
      </FinancialSummary>
      {list.length === 0 ? (
        <EmptyState title="No payments yet">
          Payments appear here once a pay period has been run.
        </EmptyState>
      ) : null}
      {list.map((p) => {
        const s = labelOf(PAYOUT_STATUS, p.status);
        return (
          <Card key={p.id} className="payment-record" aria-labelledby={`payout-${p.id}`}>
            <div className="flex items-start justify-between gap-2">
              <h2 id={`payout-${p.id}`} className="font-semibold">
                {formatLocalDate(p.periodStart)} to {formatLocalDate(p.periodEnd)}
              </h2>
              <Badge tone={s.tone}>{s.label}</Badge>
            </div>
            <p className="mt-1 text-2xl font-bold">{formatMoney(p.totalCents, currency)}</p>
            <p className="text-sm text-muted">
              {p.items.length} timesheet{p.items.length === 1 ? '' : 's'}
              {p.paidAt
                ? ` · paid ${new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(p.paidAt))}`
                : ''}
            </p>
            {p.holds.length > 0 ? (
              <div className="mt-3 space-y-2">
                {p.holds.map((h) => (
                  <Alert key={h.reason} tone="warning" title="Payment on hold">
                    {h.message}
                  </Alert>
                ))}
              </div>
            ) : null}
            {p.remittanceAvailable ? (
              <a
                href={`/api/nurse/payouts/${p.id}/remittance.pdf`}
                className={`${buttonClass('secondary')} mt-3`}
                download
              >
                Download remittance (PDF)
              </a>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}
