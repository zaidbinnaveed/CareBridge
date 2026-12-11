import { management } from '@carebridge/app';
import { Badge, Card, PageHeader } from '@carebridge/ui';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import {
  BandForm,
  CoverageForm,
  HolidayForm,
  HoursForm,
  RateForm,
  ReviewConfiguration,
  SettingForm,
} from '@/components/staff/configuration-forms';
import { formatMoney } from '@/lib/format';
import { staffPage } from '@/server/page';

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export default async function ConfigurationPage() {
  const ctx = await staffPage('admin');
  const data = await readOrForbidden(() => management.configuration(ctx));
  if (!data) return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Rates and configuration"
        description="Manage Operations settings and review money-affecting proposals."
      />
      <div className="space-y-4">
        <Card className="space-y-4">
          <h2 className="text-lg font-semibold">Service rate tables</h2>
          {data.tables.map((table) => (
            <section key={table.id} className="space-y-3">
              <h3 className="font-medium">{table.name}</h3>
              <ul className="space-y-1">
                {table.versions.map((row) => (
                  <li key={row.id}>
                    Version {row.version}, effective {row.effectiveOn}
                    {row.lines &&
                      ' | RN ' +
                        formatMoney(row.lines.hourly.RN, row.lines.currency) +
                        ' | LPN ' +
                        formatMoney(row.lines.hourly.LPN, row.lines.currency) +
                        ' | CNA ' +
                        formatMoney(row.lines.hourly.CNA, row.lines.currency)}
                  </li>
                ))}
              </ul>
              {data.canEdit && (
                <details className="space-y-3">
                  <summary className="cursor-pointer">Propose new rates</summary>
                  <RateForm
                    tableId={table.id}
                    currency={data.currency}
                    date={data.today}
                    hourly={table.versions[0]?.lines?.hourly}
                    metered={table.versions[0]?.lines?.meteredUnitCents}
                  />
                </details>
              )}
            </section>
          ))}
          {data.tables.length === 0 && data.canEdit && (
            <RateForm tableId={null} currency={data.currency} date={data.today} />
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Approval queue and history</h2>
          {data.history.length === 0 && <p className="text-muted">No configuration changes yet.</p>}
          {data.history.map((row) => (
            <section key={row.id} className="space-y-2 border-t border-border pt-3">
              <div className="flex flex-wrap gap-2">
                <strong>
                  {row.change.kind === 'rate' ? 'Service rate version' : row.change.kind}
                </strong>
                <Badge tone={row.status === 'PROPOSED' ? 'warning' : 'info'}>
                  {row.status.toLowerCase()}
                </Badge>
              </div>
              <p>
                {row.proposedBy}
                {row.reviewedBy && ' reviewed by ' + row.reviewedBy}
              </p>
              {row.change.kind === 'rate' && (
                <p>
                  Effective {row.change.effectiveOn}. RN{' '}
                  {formatMoney(row.change.hourly.RN, data.currency)}, LPN{' '}
                  {formatMoney(row.change.hourly.LPN, data.currency)}, CNA{' '}
                  {formatMoney(row.change.hourly.CNA, data.currency)}. Metered unit{' '}
                  {formatMoney(row.change.meteredUnitCents, data.currency)}.
                </p>
              )}
              {row.change.kind === 'holiday' && (
                <p>
                  {row.change.remove ? 'Remove ' : 'Set '}
                  {row.change.name}, {row.change.date} ({row.change.region}).
                </p>
              )}
              {row.change.kind === 'setting' && (
                <p>
                  {row.change.key} = {JSON.stringify(row.change.value)}
                </p>
              )}
              {row.note && <p>{row.note}</p>}
              <ReviewConfiguration
                id={row.id}
                canReview={row.canReview}
                canWithdraw={row.canWithdraw}
              />
            </section>
          ))}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Intake and service coverage</h2>
          {data.bands.map((row) => (
            <details key={row.id} className="space-y-2">
              <summary className="cursor-pointer">{row.label} complexity band</summary>
              <p>{row.description}</p>
              {data.canEdit && <BandForm row={row} />}
            </details>
          ))}
          {data.coverage.map((row) => (
            <details key={row.id} className="space-y-2">
              <summary className="cursor-pointer">
                {row.postalCode} ({row.active ? 'active' : 'inactive'})
              </summary>
              {data.canEdit && <CoverageForm postalCode={row.postalCode} active={row.active} />}
            </details>
          ))}
          {data.canEdit && (
            <details className="space-y-2">
              <summary className="cursor-pointer">Add postal coverage</summary>
              <CoverageForm />
            </details>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">Business calendar</h2>
          {data.hours.map((row) => (
            <details key={row.id} className="space-y-2">
              <summary className="cursor-pointer">
                {days[row.dayOfWeek - 1]} ({row.isOpen ? 'open' : 'closed'})
              </summary>
              <p>
                {row.timeZone}.{' '}
                {row.isOpen
                  ? 'Opening minute ' + row.opensAtMin + ', closing minute ' + row.closesAtMin
                  : 'Closed'}
              </p>
              {data.canEdit && <HoursForm row={row} />}
            </details>
          ))}
          {data.holidays.map((row) => (
            <details key={row.id} className="space-y-2">
              <summary className="cursor-pointer">
                {row.date} {row.name} ({row.region})
              </summary>
              {data.canEdit && <HolidayForm row={row} />}
            </details>
          ))}
          {data.canEdit && (
            <details className="space-y-2">
              <summary className="cursor-pointer">Add holiday</summary>
              <HolidayForm />
            </details>
          )}
        </Card>
        <Card className="space-y-3">
          <h2 className="text-lg font-semibold">System settings</h2>
          {data.settings.map((row) => (
            <details key={row.key} className="space-y-2">
              <summary className="cursor-pointer">{row.description}</summary>
              {data.canEdit ? (
                <SettingForm name={row.key} description={row.description} value={row.value} />
              ) : (
                <p>{JSON.stringify(row.value)}</p>
              )}
            </details>
          ))}
        </Card>
      </div>
    </>
  );
}
