import { auditLog } from '@carebridge/app';
import { Card, EmptyState, PageHeader } from '@carebridge/ui';
import { NoAccess, readOrForbidden, staffSettings } from '@/components/staff/access';
import { formatDateTime } from '@/lib/format';
import { staffPage } from '@/server/page';

export default async function AdminAuditPage() {
  const ctx = await staffPage('admin');
  const entries = await readOrForbidden(() => auditLog.listAudit(ctx, { limit: 200 }));
  const tz = (await staffSettings(ctx)).settings.businessTimeZone;
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every write, sign-in and sensitive read. Newest first."
      />
      {entries === null ? (
        <NoAccess />
      ) : entries.length === 0 ? (
        <EmptyState title="No entries" />
      ) : (
        <ul className="space-y-2">
          {entries.map((a) => (
            <li key={a.id}>
              <Card className="space-y-1 p-3">
                <p className="font-mono text-sm font-semibold break-all">{a.action}</p>
                <p className="text-sm text-muted">
                  {formatDateTime(a.occurredAt, tz)} · {a.entityType}
                  {a.entityId ? ` ${a.entityId}` : ''} ·{' '}
                  {a.actorType.toLowerCase().replace('_', ' ')}
                </p>
                {a.before !== null || a.after !== null ? (
                  <details>
                    <summary className="cursor-pointer text-sm">Before / after</summary>
                    <pre className="mt-1 overflow-x-auto rounded bg-surface-2 p-2 text-xs">
                      {JSON.stringify({ before: a.before, after: a.after }, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
