import { payouts } from '@carebridge/app';
import { PAYOUT_HOLD_MESSAGES, localDateInZone } from '@carebridge/domain';
import { Badge, Card, EmptyState, PageHeader, Stat } from '@carebridge/ui';
import {
  CurrencyWarning,
  NoAccess,
  readOrForbidden,
  staffSettings,
} from '@/components/staff/access';
import { PayoutControls } from '@/components/staff/payout-controls';
import { formatDateTime, formatLocalDate, formatMoney } from '@/lib/format';
import { PAYOUT_STATUS, labelOf } from '@/lib/labels';
import { staffPage } from '@/server/page';

export default async function AdminPayoutsPage() {
  const ctx = await staffPage('admin');
  const { settings, currencyUnset } = await staffSettings(ctx);
  const rows = await readOrForbidden(() => payouts.listStaffPayouts(ctx));
  const roles = ctx.principal.actor.roles;
  const canPrepare = roles.some((r) => ['BILLING', 'CLINICAL_EXEC', 'OPS_EXEC'].includes(r));
  const canRelease = roles.some((r) => ['CLINICAL_EXEC', 'OPS_EXEC'].includes(r));
  const tz = settings.businessTimeZone;
  return (
    <>
      <PageHeader
        title="Payouts"
        description="Weekly Mon–Sun pay periods. Hold reasons are stored with each payout."
      />
      <div className="space-y-4">
        {currencyUnset ? <CurrencyWarning /> : null}
        {rows === null ? (
          <NoAccess />
        ) : (
          <>
            {canPrepare ? (
              <Card>
                <PayoutControls today={localDateInZone(ctx.now(), tz)} canRelease={canRelease} />
              </Card>
            ) : null}
            {rows.length === 0 ? (
              <EmptyState title="No payouts yet">Prepare a payout run for a pay period.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {[...rows].reverse().map((p) => {
                  const s = labelOf(PAYOUT_STATUS, p.status);
                  return (
                    <li key={p.id}>
                      <Card
                        aria-label={`Payout for ${p.nurse.displayName}, ${p.periodStart}`}
                        className="space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <h2 className="text-lg font-semibold">{p.nurse.displayName}</h2>
                            <p className="text-sm text-muted">
                              {formatLocalDate(p.periodStart)} to {formatLocalDate(p.periodEnd)}
                            </p>
                          </div>
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </div>
                        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                          <Stat
                            label="Total"
                            value={formatMoney(p.totalCents, settings.currency)}
                          />
                          <Stat label="Timesheets" value={p.items} />
                          <Stat label="Rail reference" value={p.railReference ?? '—'} />
                          <Stat
                            label="Paid"
                            value={p.paidAt ? formatDateTime(p.paidAt, tz) : '—'}
                          />
                        </dl>
                        {p.holdReasons.length > 0 ? (
                          <ul className="list-disc space-y-1 pl-5 text-sm">
                            {p.holdReasons.map((r) => (
                              <li key={r}>{PAYOUT_HOLD_MESSAGES[r]}</li>
                            ))}
                          </ul>
                        ) : null}
                      </Card>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </>
  );
}
