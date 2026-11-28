import { auditLog } from '@carebridge/app';
import { handle } from '@/server/http';
import { staffContext } from '@/server/principal';

/** Privacy #5: the audit log (Auditor, read-only). */
export const GET = (request: Request) =>
  handle(async () => {
    const service = await staffContext(request);
    const q = new URL(request.url).searchParams;
    return auditLog.listAudit(service, {
      entityType: q.get('entityType') ?? undefined,
      entityId: q.get('entityId') ?? undefined,
      limit: Number(q.get('limit') ?? 200),
    });
  });
