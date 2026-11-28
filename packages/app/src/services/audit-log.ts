/** Reading the audit log (Auditor only, policy `auditLog.view`). */
import type { ServiceContext } from '../context.ts';
import { requireCan } from './support.ts';

export interface AuditEntryDto {
  readonly id: string;
  readonly occurredAt: string;
  readonly actorType: string;
  readonly actorStaffId: string | null;
  readonly actorPortalAccountId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly before: unknown;
  readonly after: unknown;
  readonly requestId: string | null;
}

export async function listAudit(
  ctx: ServiceContext,
  filter: { entityType?: string | undefined; entityId?: string | undefined; limit?: number } = {},
): Promise<AuditEntryDto[]> {
  requireCan(ctx, 'auditLog.view', {});
  const rows = await ctx.repos.audit.list({
    ...(filter.entityType ? { entityType: filter.entityType } : {}),
    ...(filter.entityId ? { entityId: filter.entityId } : {}),
    limit: Math.min(Math.max(filter.limit ?? 200, 1), 1000),
  });
  return rows.map((a) => ({
    id: a.id,
    occurredAt: a.occurredAt.toISOString(),
    actorType: a.actorType,
    actorStaffId: a.actorStaffId,
    actorPortalAccountId: a.actorPortalAccountId,
    action: a.action,
    entityType: a.entityType,
    entityId: a.entityId,
    before: a.before,
    after: a.after,
    requestId: a.requestId,
  }));
}
