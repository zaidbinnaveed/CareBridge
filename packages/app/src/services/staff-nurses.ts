import { audit } from '../audit.ts';
import { NotFoundError } from '../errors.ts';
/**
 * Staff view of nurses (minimal Phase 1 staff surface): list and detail,
 * executive stage decisions (force Bench Hold / Inactive, lift a hold,
 * reactivate). Credential and tax-form review live in onboarding.ts.
 */
import {
  CREDENTIAL_TYPES,
  nurseAvailability,
  type NurseAvailability,
  type CredentialStatus,
  type CredentialType,
  type NurseStage,
} from '@carebridge/domain';
import {
  availabilityWindow,
  type NurseStageActionInput,
  type NurseTagsInput,
} from '@carebridge/domain/schemas';
import { loadSettings, type ServiceContext } from '../context.ts';
import type { NurseProfileRow } from '../records.ts';
import { applyNurseEvent, liftExecutiveHold } from './nurse-stage.ts';
import { getNurseOrThrow, localOf, requireCan, requireStaff } from './support.ts';

export interface StaffNurseSummaryDto {
  readonly id: string;
  readonly legalName: string;
  readonly displayName: string;
  readonly roleTier: string;
  readonly stage: NurseStage;
  readonly taxFormsComplete: boolean;
  readonly hourlyRateCents: number | null;
  readonly credentials: Record<CredentialType, CredentialStatus>;
  /** Documents or tax forms waiting for a staff decision. */
  readonly awaitingReview: number;
  readonly hold: {
    readonly source: string | null;
    readonly reason: string | null;
    readonly since: string | null;
    readonly pendingLift: { readonly reason: string; readonly requires: readonly string[] } | null;
  } | null;
}

export interface StaffNurseDetailDto extends StaffNurseSummaryDto {
  readonly email: string;
  readonly phone: string | null;
  readonly languages: readonly string[];
  readonly zone: string | null;
  readonly zoneId: string | null;
  readonly credentialDetails: {
    readonly type: CredentialType;
    readonly status: CredentialStatus;
    readonly issuedOn: string | null;
    readonly expiresOn: string | null;
    readonly verifiedAt: string | null;
    readonly rejectionReason: string | null;
    readonly documents: {
      readonly id: string;
      readonly filename: string;
      readonly uploadedAt: string;
      readonly issuedOn: string;
      readonly expiresOn: string;
      readonly awaitingReview: boolean;
    }[];
  }[];
  readonly agreements: {
    readonly kind: string;
    readonly status: string;
    readonly signedAt: string | null;
  }[];
  readonly taxForms: {
    readonly id: string;
    readonly filename: string;
    readonly uploadedAt: string;
    readonly status: 'AWAITING_REVIEW' | 'VERIFIED' | 'REJECTED';
  }[];
}

async function summary(ctx: ServiceContext, n: NurseProfileRow): Promise<StaffNurseSummaryDto> {
  const creds = await ctx.repos.credentials.listByNurse(n.id);
  let awaiting = 0;
  for (const c of creds) {
    awaiting += (await ctx.repos.credentials.listDocuments(c.id)).filter(
      (d) => !d.reviewedAt,
    ).length;
  }
  awaiting += (await ctx.repos.taxForms.listByNurse(n.id)).filter(
    (d) => !d.verifiedAt && !d.rejectionReason,
  ).length;
  const credentials = Object.fromEntries(
    CREDENTIAL_TYPES.map((t) => [t, creds.find((c) => c.type === t)?.status ?? 'MISSING']),
  ) as Record<CredentialType, CredentialStatus>;
  return {
    id: n.id,
    legalName: n.legalName,
    displayName: n.displayName,
    roleTier: n.roleTier,
    stage: n.stage,
    taxFormsComplete: n.taxFormsComplete,
    hourlyRateCents: n.hourlyRateCents,
    credentials,
    awaitingReview: awaiting,
    hold:
      n.stage === 'BENCH_HOLD' || n.stage === 'INACTIVE'
        ? {
            source: n.benchHoldSource,
            reason: n.benchHoldReason,
            since: n.benchHoldStartedAt?.toISOString() ?? n.stageChangedAt.toISOString(),
            pendingLift: n.benchHoldLiftReason
              ? { reason: n.benchHoldLiftReason, requires: n.benchHoldLiftRequires }
              : null,
          }
        : null,
  };
}

/** Clinical Exec, Ops Exec (and Auditor, read-only) see nurse stages (policy). */
export async function listNurses(ctx: ServiceContext): Promise<StaffNurseSummaryDto[]> {
  requireCan(ctx, 'nurse.status.view', { nurseId: '' });
  return Promise.all((await ctx.repos.nurses.list()).map((n) => summary(ctx, n)));
}

/** One snapshot for the admin roster, with no episode or patient fields. */
export async function listNurseRoster(ctx: ServiceContext): Promise<{
  asOf: string;
  timeZone: string;
  nurses: (StaffNurseSummaryDto & { availabilityNow: NurseAvailability })[];
}> {
  requireCan(ctx, 'nurse.status.view', { nurseId: '' });
  const now = ctx.now();
  const [profiles, activeShifts, settings] = await Promise.all([
    ctx.repos.nurses.list(),
    ctx.repos.shifts.list({ from: now, to: new Date(now.getTime() + 1) }),
    loadSettings(ctx.repos),
  ]);
  const assignments = await ctx.repos.assignments.listByShifts(
    activeShifts
      .filter((s) => s.status !== 'CANCELLED' && s.status !== 'COMPLETED')
      .map((s) => s.id),
  );
  const scheduled = new Set(
    assignments.filter((a) => a.status === 'ASSIGNED').map((a) => a.nurseId),
  );
  const timeZone = settings.businessTimeZone;
  const nurses = await Promise.all(
    profiles.map(async (n) => {
      const windows = Array.isArray(n.availability)
        ? n.availability.flatMap((value: unknown) => {
            const parsed = availabilityWindow.safeParse(value);
            return parsed.success ? [parsed.data] : [];
          })
        : [];
      return {
        ...(await summary(ctx, n)),
        availabilityNow: nurseAvailability(n.stage, windows, scheduled.has(n.id), now, timeZone),
      };
    }),
  );
  return { asOf: now.toISOString(), timeZone, nurses };
}

export async function getNurseForStaff(
  ctx: ServiceContext,
  nurseId: string,
): Promise<StaffNurseDetailDto> {
  requireStaff(ctx);
  requireCan(ctx, 'nurse.status.view', { nurseId });
  const n = await getNurseOrThrow(ctx, nurseId);
  const account = await ctx.repos.portalAccounts.get(n.portalAccountId);
  const zone = n.zoneId ? await ctx.repos.nurses.getZone(n.zoneId) : null;
  const creds = await ctx.repos.credentials.listByNurse(n.id);
  const credentialDetails = [];
  for (const type of CREDENTIAL_TYPES) {
    const c = creds.find((x) => x.type === type);
    const docs = c ? await ctx.repos.credentials.listDocuments(c.id) : [];
    credentialDetails.push({
      type,
      status: c?.status ?? ('MISSING' as const),
      issuedOn: c?.issuedOn ? localOf(c.issuedOn) : null,
      expiresOn: c?.expiresOn ? localOf(c.expiresOn) : null,
      verifiedAt: c?.verifiedAt?.toISOString() ?? null,
      rejectionReason: c?.rejectionReason ?? null,
      documents: docs.map((d) => ({
        id: d.id,
        filename: d.originalFilename,
        uploadedAt: d.uploadedAt.toISOString(),
        issuedOn: localOf(d.issuedOn),
        expiresOn: localOf(d.expiresOn),
        awaitingReview: d.reviewedAt === null,
      })),
    });
  }
  return {
    ...(await summary(ctx, n)),
    email: account?.email ?? '',
    phone: account?.phone ?? null,
    languages: n.languages,
    zone: zone?.name ?? null,
    zoneId: n.zoneId,
    credentialDetails,
    agreements: (await ctx.repos.agreements.listByNurse(n.id)).map((a) => ({
      kind: a.kind,
      status: a.status,
      signedAt: a.signedAt?.toISOString() ?? null,
    })),
    taxForms: (await ctx.repos.taxForms.listByNurse(n.id)).map((d) => ({
      id: d.id,
      filename: d.originalFilename,
      uploadedAt: d.uploadedAt.toISOString(),
      status: d.verifiedAt ? 'VERIFIED' : d.rejectionReason ? 'REJECTED' : 'AWAITING_REVIEW',
    })),
  };
}

/** Executive decisions: force Bench Hold / Inactive, lift a hold, reactivate. */
export async function nurseStageAction(
  ctx: ServiceContext,
  nurseId: string,
  input: NurseStageActionInput,
): Promise<{ stage: NurseStage; pending: string[] }> {
  requireCan(ctx, 'nurse.forceHoldOrInactive', {});
  return ctx.repos.transaction(async () => {
    if (input.action === 'EXEC_LIFT_HOLD') {
      const r = await liftExecutiveHold(ctx, nurseId, input.reason, input.reverify ?? []);
      return { stage: (await getNurseOrThrow(ctx, nurseId)).stage, pending: r.pending };
    }
    const updated = await applyNurseEvent(ctx, nurseId, input.action, { reason: input.reason });
    return { stage: updated.stage, pending: [] };
  });
}

/** Reviewers can retrieve a document only through the owning nurse's record. */
export async function downloadNurseDocument(
  ctx: ServiceContext,
  nurseId: string,
  kind: 'credential' | 'tax-form',
  documentId: string,
) {
  requireCan(ctx, 'nurse.credential.verify', {});
  await getNurseOrThrow(ctx, nurseId);
  const documents =
    kind === 'tax-form'
      ? await ctx.repos.taxForms.listByNurse(nurseId)
      : (
          await Promise.all(
            (await ctx.repos.credentials.listByNurse(nurseId)).map(({ id }) =>
              ctx.repos.credentials.listDocuments(id),
            ),
          )
        ).flat();
  const document = documents.find(({ id }) => id === documentId);
  if (!document) throw new NotFoundError('document not found');
  const object = await ctx.integrations.fileStorage.getObject(document.storageKey);
  if (!object) throw new NotFoundError('document content unavailable');
  await ctx.repos.transaction(() =>
    audit(ctx, {
      action: 'nurse.document.downloaded',
      entityType: kind === 'tax-form' ? 'TaxFormDocument' : 'CredentialDocument',
      entityId: document.id,
      after: { nurseId },
    }),
  );
  return { body: object.body, mimeType: document.mimeType };
}

export async function listSchedulingZones(ctx: ServiceContext) {
  requireCan(ctx, 'nurse.tags.edit', {});
  return ctx.repos.nurses.listZones();
}

export async function updateNurseTags(ctx: ServiceContext, nurseId: string, input: NurseTagsInput) {
  requireCan(ctx, 'nurse.tags.edit', {});
  return ctx.repos.transaction(async () => {
    const nurse = await getNurseOrThrow(ctx, nurseId);
    if (input.zoneId && !(await ctx.repos.nurses.getZone(input.zoneId))) {
      throw new NotFoundError('zone not found');
    }
    const seen = new Set<string>();
    const languages = input.languages.filter((language) => {
      const key = language.toLocaleLowerCase('en');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const after = { zoneId: input.zoneId, languages };
    await ctx.repos.nurses.update(nurseId, after);
    await audit(ctx, {
      action: 'nurse.tags.updated',
      entityType: 'NurseProfile',
      entityId: nurseId,
      before: { zoneId: nurse.zoneId, languages: nurse.languages },
      after,
    });
    return after;
  });
}
