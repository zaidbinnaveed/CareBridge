/** Helpers shared by the application services. */
import {
  authorize,
  localDateInZone,
  type Action,
  type ActionResources,
  type CredentialFacts,
  type LocalDate,
  type NurseFacts,
} from '@carebridge/domain';
import { staffPrincipal, type ServiceContext } from '../context.ts';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../errors.ts';
import type { CredentialRow, NurseAgreementRow, NurseProfileRow } from '../records.ts';

/** Role + scope check through the single policy module. */
export function requireCan<A extends Action>(
  ctx: ServiceContext,
  action: A,
  resource: ActionResources[A],
): void {
  const p = ctx.principal;
  // Background jobs and vendor callbacks act as SYSTEM. A system principal is only
  // ever created by trusted server code (the scheduler), never from a request.
  if (p.kind === 'system') return;
  if (p.kind !== 'staff' && p.kind !== 'nurse') throw new UnauthorizedError();
  const decision = authorize(p.actor, action, resource);
  if (!decision.allowed) throw new ForbiddenError(`${action}: ${decision.reason}`);
}

export function requireStaff(ctx: ServiceContext): { staffUserId: string } {
  if (ctx.principal.kind !== 'staff') throw new UnauthorizedError('staff sign-in required');
  return { staffUserId: ctx.principal.staffUserId };
}

/** Recheck management writes after acquiring the transaction lock. */
export async function currentStaffContext(ctx: ServiceContext) {
  const { staffUserId } = requireStaff(ctx);
  const staff = await ctx.repos.staffUsers.get(staffUserId);
  if (!staff || staff.deletedAt || staff.status !== 'ACTIVE')
    throw new ForbiddenError('Active staff account required');
  const delegated =
    staff.reconciliationDelegatedUntil && staff.reconciliationDelegatedUntil > ctx.now();
  return {
    staff,
    context: {
      ...ctx,
      principal: staffPrincipal(
        staff.id,
        staff.roles,
        delegated ? ['RECONCILIATION_APPROVAL'] : [],
      ),
    },
  };
}

/** The signed-in nurse. Every /api/nurse read is scoped to this id. */
export async function requireNurse(ctx: ServiceContext): Promise<NurseProfileRow> {
  if (ctx.principal.kind !== 'nurse') throw new UnauthorizedError('nurse sign-in required');
  const nurse = await ctx.repos.nurses.get(ctx.principal.nurseId);
  if (!nurse || nurse.deletedAt) throw new UnauthorizedError('nurse profile not found');
  return nurse;
}

export async function getNurseOrThrow(ctx: ServiceContext, nurseId: string) {
  const nurse = await ctx.repos.nurses.get(nurseId);
  if (!nurse || nurse.deletedAt) throw new NotFoundError('nurse not found');
  return nurse;
}

/** @db.Date values are UTC-midnight Dates. */
export const dateOnly = (d: LocalDate): Date => new Date(`${d}T00:00:00Z`);
export const localOf = (d: Date): LocalDate => d.toISOString().slice(0, 10);
export const today = (ctx: ServiceContext, timeZone: string): LocalDate =>
  localDateInZone(ctx.now(), timeZone);

export function credentialFacts(c: CredentialRow): CredentialFacts & { id: string } {
  return {
    id: c.id,
    type: c.type,
    status: c.status,
    expiresOn: c.expiresOn ? localOf(c.expiresOn) : null,
    verifiedAt: c.verifiedAt,
  };
}

const latestSigned = (rows: readonly NurseAgreementRow[]): Date | null =>
  rows
    .filter((r) => r.status === 'SIGNED' && r.signedAt)
    .map((r) => r.signedAt as Date)
    .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;

/** Everything the nurse stage gates (BR-2, BR-5) need, read from the repositories. */
export async function loadNurseFacts(
  ctx: ServiceContext,
  nurse: NurseProfileRow,
): Promise<NurseFacts> {
  const [credentials, agreements] = await Promise.all([
    ctx.repos.credentials.listByNurse(nurse.id),
    ctx.repos.agreements.listByNurse(nurse.id),
  ]);
  return {
    stage: nurse.stage,
    credentials: credentials.map(credentialFacts),
    contractorAgreementSignedAt: latestSigned(agreements.filter((a) => a.kind === 'CONTRACTOR')),
    privacyAcknowledgementSignedAt: latestSigned(agreements.filter((a) => a.kind === 'PRIVACY')),
    benchHold:
      nurse.benchHoldSource && nurse.benchHoldStartedAt
        ? { source: nurse.benchHoldSource, startedAt: nurse.benchHoldStartedAt }
        : null,
    reactivatedAt: nurse.reactivatedAt,
  };
}

/** Bytes at the start of each accepted upload type (N-2.2): the claimed type must match. */
export function sniffMimeType(body: Uint8Array): string | null {
  const starts = (sig: number[]) => sig.every((b, i) => body[i] === b);
  if (starts([0x25, 0x50, 0x44, 0x46])) return 'application/pdf';
  if (starts([0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  return null;
}

export const EXTENSION: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
