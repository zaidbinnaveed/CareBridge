/**
 * Privacy boundary #5: every write, every login and every view of an address
 * or payout goes to AuditLog. Services call `audit()` inside the same
 * transaction as the write, so a rolled-back write leaves no audit entry and
 * a committed write always has one.
 *
 * Before/after snapshots are whitelisted per entity by the caller; secrets
 * (password hashes, MFA secrets, session tokens) are never passed in, and
 * `redact` strips them defensively if they ever are.
 */
import type { ServiceContext } from './context.ts';
import type { AuditLogRow } from './records.ts';

const SECRET_KEYS = new Set([
  'passwordHash',
  'mfaSecretEnc',
  'tokenHash',
  'password',
  'token',
  'secret',
  'storageKey',
]);

export function redact(value: unknown): unknown {
  if (value === null || value === undefined) return value ?? null;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (!SECRET_KEYS.has(k)) out[k] = redact(v);
    }
    return out;
  }
  return value;
}

export interface AuditInput {
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly before?: unknown;
  readonly after?: unknown;
}

export async function audit(ctx: ServiceContext, input: AuditInput): Promise<AuditLogRow> {
  const p = ctx.principal;
  const portalId =
    p.kind === 'nurse' || p.kind === 'family' || p.kind === 'partner' ? p.portalAccountId : null;
  return ctx.repos.audit.append({
    occurredAt: ctx.now(),
    actorType: p.kind === 'staff' ? 'STAFF' : portalId ? 'PORTAL_ACCOUNT' : 'SYSTEM',
    actorStaffId: p.kind === 'staff' ? p.staffUserId : null,
    actorPortalAccountId: portalId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    before: redact(input.before ?? null),
    after: redact(
      p.kind === 'system' ? { ...(input.after as object | undefined), job: p.job } : input.after,
    ),
    ipAddress: ctx.request.ipAddress,
    userAgent: ctx.request.userAgent,
    requestId: ctx.request.requestId,
  });
}

/** Audit for actions by a portal account that is not (yet) a signed-in nurse. */
export async function auditAccount(
  ctx: ServiceContext,
  portalAccountId: string | null,
  input: AuditInput,
): Promise<AuditLogRow> {
  return ctx.repos.audit.append({
    occurredAt: ctx.now(),
    actorType: portalAccountId ? 'PORTAL_ACCOUNT' : 'SYSTEM',
    actorStaffId: null,
    actorPortalAccountId: portalAccountId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    before: redact(input.before ?? null),
    after: redact(input.after ?? null),
    ipAddress: ctx.request.ipAddress,
    userAgent: ctx.request.userAgent,
    requestId: ctx.request.requestId,
  });
}
