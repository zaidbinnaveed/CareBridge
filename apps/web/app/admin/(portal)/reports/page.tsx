import { management } from '@carebridge/app';
import { Card, EmptyState, PageHeader } from '@carebridge/ui';
import Link from 'next/link';
import { NoAccess, readOrForbidden } from '@/components/staff/access';
import { formatMoney } from '@/lib/format';
import { staffPage } from '@/server/page';

export default async function ReportsPage() {
  const ctx = await staffPage('admin');
  const report = await readOrForbidden(() => management.invoiceReport(ctx));
  if (!report) return <NoAccess />;
  return (
    <>
      <PageHeader
        title="Financial reports"
        description="Invoices issued from approved weekly reconciliations."
      />
      <p className="mb-4">
        <Link className="underline" href="/admin/reconciliation">
          View weekly reconciliation history
        </Link>
      </p>
      {report.invoices.length === 0 ? (
        <EmptyState title="No invoices have been issued" />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {['Invoice', 'Episode', 'Care week', 'Status', 'Amount'].map((label) => (
                  <th scope="col" key={label} className="p-2">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {report.invoices.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <th scope="row" className="p-2 font-medium">
                    {row.number}
                  </th>
                  <td className="p-2">{row.episodeCode}</td>
                  <td className="p-2">
                    {row.start} to {row.end}
                  </td>
                  <td className="p-2">{row.status.toLowerCase()}</td>
                  <td className="p-2">{formatMoney(row.totalCents, report.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
