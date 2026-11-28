/**
 * Nurse onboarding and credentials: N-1.2 to N-1.6, N-2.1 to N-2.5, and the
 * staff side (verify / reject credentials and tax forms). Every write is
 * audited inside the same transaction.
 */
import { randomUUID } from 'node:crypto';
import {
  CREDENTIAL_TYPES,
  PAYOUT_HOLD_MESSAGES,
  daysUntilExpiry,
  effectiveCredentialStatus,
  isValidCredentialStatus,
  toNurseCredentialDto,
  toNurseProfileDto,
  type CredentialType,
  type NurseCredentialDto,
  type NurseProfileDto,
  type NurseStage,
} from '@carebridge/domain';
import type {
  CredentialUploadInput,
  TaxFormUploadInput,
  UpdateMeInput,
} from '@carebridge/domain/schemas';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import type { AgreementKind, NurseAgreementRow, NurseProfileRow } from '../records.ts';
import { verifyStepUp } from '../auth/service.ts';
import { requestEmailVerification } from './email-verification.ts';
import { tryAutoAdvance } from './nurse-stage.ts';
import { recomputePayoutHoldsForNurse } from './payouts.ts';
import {
  EXTENSION,
  dateOnly,
  getNurseOrThrow,
  localOf,
  requireCan,
  requireNurse,
  sniffMimeType,
} from './support.ts';

export const DOCUMENT_VERSIONS: Record<AgreementKind, string> = {
  CONTRACTOR: 'contractor-v1',
  PRIVACY: 'privacy-v1',
};

// ---------------------------------------------------------------------------
// Profile (N-1.2 to N-1.4)
// ---------------------------------------------------------------------------

export async function profileDto(ctx: ServiceContext, nurse: NurseProfileRow) {
  const account = await ctx.repos.portalAccounts.get(nurse.portalAccountId);
  if (!account) throw new NotFoundError('account not found');
  const zone = nurse.zoneId ? await ctx.repos.nurses.getZone(nurse.zoneId) : null;
  return toNurseProfileDto({
    id: nurse.id,
    legalName: nurse.legalName,
    displayName: nurse.displayName,
    roleTier: nurse.roleTier,
    stage: nurse.stage,
    languages: nurse.languages,
    specialties: nurse.specialties,
    availability: nurse.availability,
    taxFormsComplete: nurse.taxFormsComplete,
    benchHoldReason: nurse.benchHoldReason,
    zone: zone ? { name: zone.name } : null,
    portalAccount: {
      email: account.email,
      phone: account.phone,
      pendingEmail: account.pendingEmail,
      emailConsent: account.emailConsent,
      smsConsent: account.smsConsent,
    },
  });
}

export async function getMe(ctx: ServiceContext): Promise<NurseProfileDto> {
  return profileDto(ctx, await requireNurse(ctx));
}

/** N-1.3: phone, availability and consent change at once; email waits for verification. */
export async function updateMe(
  ctx: ServiceContext,
  input: UpdateMeInput,
): Promise<NurseProfileDto> {
  // Owner decision 2026-11-28: an email change always needs a fresh MFA code,
  // checked (and a wrong code recorded) before anything else changes.
  const before = await requireNurse(ctx);
  const current = await ctx.repos.portalAccounts.get(before.portalAccountId);
  if (!current) throw new NotFoundError('account not found');
  if (input.email !== undefined && input.email !== current.email.toLowerCase()) {
    await verifyStepUp(ctx, 'portal', current.id, input.mfaCode, 'email.change');
  }
  return ctx.repos.transaction(async () => {
    const nurse = await requireNurse(ctx);
    const account = await ctx.repos.portalAccounts.get(nurse.portalAccountId);
    if (!account) throw new NotFoundError('account not found');
    const now = ctx.now();

    const accountPatch: Record<string, unknown> = {};
    if (input.phone !== undefined) accountPatch.phone = input.phone;
    if (input.emailConsent !== undefined && input.emailConsent !== account.emailConsent) {
      accountPatch.emailConsent = input.emailConsent;
      accountPatch.emailConsentAt = input.emailConsent ? now : null;
    }
    if (input.smsConsent !== undefined && input.smsConsent !== account.smsConsent) {
      accountPatch.smsConsent = input.smsConsent;
      accountPatch.smsConsentAt = input.smsConsent ? now : null;
    }
    if (Object.keys(accountPatch).length > 0) {
      await ctx.repos.portalAccounts.update(account.id, accountPatch);
      await audit(ctx, {
        action: 'nurse.contact.updated',
        entityType: 'PortalAccount',
        entityId: account.id,
        before: {
          phone: account.phone,
          emailConsent: account.emailConsent,
          smsConsent: account.smsConsent,
        },
        after: accountPatch,
      });
    }
    if (input.availability !== undefined) {
      await ctx.repos.nurses.update(nurse.id, { availability: input.availability });
      await audit(ctx, {
        action: 'nurse.availability.updated',
        entityType: 'NurseProfile',
        entityId: nurse.id,
        before: { availability: nurse.availability },
        after: { availability: input.availability },
      });
    }
    if (input.email !== undefined && input.email !== account.email.toLowerCase()) {
      await requestEmailVerification(ctx, account.id, input.email);
    }
    return profileDto(ctx, await requireNurse(ctx));
  });
}

// ---------------------------------------------------------------------------
// Credentials (N-2.1, N-2.2)
// ---------------------------------------------------------------------------

async function credentialDtos(ctx: ServiceContext, nurseId: string): Promise<NurseCredentialDto[]> {
  const rows = await ctx.repos.credentials.listByNurse(nurseId);
  const out: NurseCredentialDto[] = [];
  for (const type of CREDENTIAL_TYPES) {
    const c = rows.find((r) => r.type === type);
    const documents = c ? await ctx.repos.credentials.listDocuments(c.id) : [];
    const latest = documents.at(-1);
    out.push(
      toNurseCredentialDto({
        type,
        status: c?.status ?? 'MISSING',
        renewalPending:
          !!c && isValidCredentialStatus(c.status) && !!latest && latest.reviewedAt === null,
        issuedOn: c?.issuedOn ?? null,
        expiresOn: c?.expiresOn ?? null,
        rejectionReason: c?.rejectionReason ?? null,
        documents,
      }),
    );
  }
  return out;
}

export async function listMyCredentials(ctx: ServiceContext): Promise<NurseCredentialDto[]> {
  const nurse = await requireNurse(ctx);
  return credentialDtos(ctx, nurse.id);
}

export interface UploadedFile {
  readonly body: Uint8Array;
}

function checkFile(meta: { mimeType: string; sizeBytes: number }, file: UploadedFile) {
  if (file.body.byteLength !== meta.sizeBytes) {
    throw new ValidationError('file size does not match the declared size');
  }
  const sniffed = sniffMimeType(file.body);
  if (sniffed !== meta.mimeType) {
    throw new ValidationError('file content is not a PDF, JPG or PNG matching its declared type');
  }
}

/** N-2.2: upload; status becomes Submitted pending staff verification. */
export async function uploadCredentialDocument(
  ctx: ServiceContext,
  input: CredentialUploadInput,
  file: UploadedFile,
): Promise<NurseCredentialDto[]> {
  checkFile(input, file);
  return ctx.repos.transaction(async () => {
    const nurse = await requireNurse(ctx);
    if (nurse.stage === 'INACTIVE')
      throw new BlockedError('inactive nurses cannot upload documents');
    const settings = await loadSettings(ctx.repos);
    if (daysUntilExpiry(input.expiresOn, ctx.now(), settings.businessTimeZone) <= 0) {
      throw new BlockedError('this document has already expired');
    }
    let credential = (await ctx.repos.credentials.listByNurse(nurse.id)).find(
      (c) => c.type === input.type,
    );
    credential ??= await ctx.repos.credentials.insert({
      nurseId: nurse.id,
      type: input.type,
      status: 'MISSING',
      issuedOn: null,
      expiresOn: null,
      verifiedById: null,
      verifiedAt: null,
      rejectionReason: null,
    });
    const docId = randomUUID();
    const storageKey = `credentials/${nurse.id}/${credential.id}/${docId}.${EXTENSION[input.mimeType]}`;
    await ctx.integrations.fileStorage.putObject({
      key: storageKey,
      body: file.body,
      contentType: input.mimeType,
    });
    const doc = await ctx.repos.credentials.insertDocument({
      id: docId,
      credentialId: credential.id,
      storageKey,
      originalFilename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      issuedOn: dateOnly(input.issuedOn),
      expiresOn: dateOnly(input.expiresOn),
      uploadedAt: ctx.now(),
      reviewedAt: null,
    });
    // A renewal of a still-valid credential keeps it valid until staff review the new document.
    if (!isValidCredentialStatus(credential.status)) {
      await ctx.repos.credentials.update(credential.id, {
        status: 'SUBMITTED',
        issuedOn: doc.issuedOn,
        expiresOn: doc.expiresOn,
        verifiedAt: null,
        verifiedById: null,
        rejectionReason: null,
      });
    }
    await audit(ctx, {
      action: 'credential.document.uploaded',
      entityType: 'CredentialDocument',
      entityId: doc.id,
      before: { credentialStatus: credential.status },
      after: {
        credentialId: credential.id,
        type: input.type,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        issuedOn: input.issuedOn,
        expiresOn: input.expiresOn,
      },
    });
    await tryAutoAdvance(ctx, nurse.id);
    return credentialDtos(ctx, nurse.id);
  });
}

// ---------------------------------------------------------------------------
// Staff: verify / reject credentials (minimal staff surface)
// ---------------------------------------------------------------------------

export async function reviewCredential(
  ctx: ServiceContext,
  nurseId: string,
  type: CredentialType,
  input: { decision: 'VERIFY' | 'REJECT'; rejectionReason?: string | undefined },
): Promise<{ stage: NurseStage }> {
  requireCan(ctx, 'nurse.credential.verify', {});
  return ctx.repos.transaction(async () => {
    await getNurseOrThrow(ctx, nurseId);
    const credential = (await ctx.repos.credentials.listByNurse(nurseId)).find(
      (c) => c.type === type,
    );
    if (!credential) throw new NotFoundError(`no ${type} credential`);
    const docs = await ctx.repos.credentials.listDocuments(credential.id);
    const pending = docs.filter((d) => d.reviewedAt === null).at(-1) ?? null;
    const settings = await loadSettings(ctx.repos);
    const now = ctx.now();
    const staffId = ctx.principal.kind === 'staff' ? ctx.principal.staffUserId : null;
    const before = { status: credential.status, verifiedAt: credential.verifiedAt };

    if (input.decision === 'VERIFY') {
      const reverify = !pending && isValidCredentialStatus(credential.status);
      if (!pending && !reverify) throw new BlockedError('there is no document to verify');
      const issuedOn = pending ? pending.issuedOn : credential.issuedOn;
      const expiresOn = pending ? pending.expiresOn : credential.expiresOn;
      if (!expiresOn) throw new BlockedError('the credential has no expiry date');
      const status = effectiveCredentialStatus(
        { type, status: 'VERIFIED', expiresOn: localOf(expiresOn) },
        now,
        settings.businessTimeZone,
        Math.max(...settings.credentialAlertThresholdsDays),
      );
      if (status === 'EXPIRED') throw new BlockedError('the document has already expired');
      const after = await ctx.repos.credentials.update(credential.id, {
        status,
        issuedOn,
        expiresOn,
        verifiedAt: now,
        verifiedById: staffId,
        rejectionReason: null,
      });
      for (const d of docs.filter((x) => x.reviewedAt === null)) {
        await ctx.repos.credentials.updateDocument(d.id, { reviewedAt: now });
      }
      await audit(ctx, {
        action: reverify ? 'credential.reverified' : 'credential.verified',
        entityType: 'Credential',
        entityId: credential.id,
        before,
        after: {
          nurseId,
          status: after.status,
          verifiedAt: after.verifiedAt,
          expiresOn: localOf(expiresOn),
        },
      });
    } else {
      if (!pending) throw new BlockedError('there is no document awaiting review');
      await ctx.repos.credentials.updateDocument(pending.id, { reviewedAt: now });
      const renewal = isValidCredentialStatus(credential.status);
      const after = await ctx.repos.credentials.update(credential.id, {
        status: renewal ? credential.status : 'REJECTED',
        rejectionReason: renewal
          ? `Renewal document rejected: ${input.rejectionReason}`
          : (input.rejectionReason ?? null),
      });
      await audit(ctx, {
        action: 'credential.rejected',
        entityType: 'Credential',
        entityId: credential.id,
        before,
        after: { nurseId, status: after.status, rejectionReason: after.rejectionReason },
      });
    }
    return { stage: await tryAutoAdvance(ctx, nurseId) };
  });
}

// ---------------------------------------------------------------------------
// Agreements (N-1.5, N-1.6) through the e-signature adapter
// ---------------------------------------------------------------------------

const SIGNABLE_STAGES: Record<AgreementKind, readonly NurseStage[]> = {
  // N-1.5: the contractor agreement once the stage is Contract Sent.
  CONTRACTOR: ['CONTRACT_SENT'],
  // N-1.6: privacy acknowledgement any time before Bench Approved.
  PRIVACY: ['APPLIED', 'CREDENTIALING', 'CONTRACT_SENT'],
};

const signedSince = (rows: readonly NurseAgreementRow[], since: Date | null) =>
  rows.some(
    (r) =>
      r.status === 'SIGNED' && r.signedAt && (!since || r.signedAt.getTime() >= since.getTime()),
  );

export async function startSigning(
  ctx: ServiceContext,
  kind: AgreementKind,
): Promise<{ signingUrl: string }> {
  return ctx.repos.transaction(async () => {
    const nurse = await requireNurse(ctx);
    if (!SIGNABLE_STAGES[kind].includes(nurse.stage)) {
      throw new BlockedError(
        kind === 'CONTRACTOR'
          ? 'the contractor agreement can be signed once your stage is Contract Sent'
          : 'the privacy acknowledgement cannot be signed at this stage',
      );
    }
    const rows = await ctx.repos.agreements.listByNurse(nurse.id, kind);
    if (signedSince(rows, nurse.reactivatedAt)) throw new ConflictError('already signed');
    const account = await ctx.repos.portalAccounts.get(nurse.portalAccountId);
    if (!account) throw new NotFoundError('account not found');

    for (const open of rows.filter((r) => r.status === 'SENT' || r.status === 'VIEWED')) {
      if (open.envelopeId) {
        await ctx.integrations.eSignature.voidEnvelope(open.envelopeId, 'superseded');
      }
      await ctx.repos.agreements.update(open.id, { status: 'VOIDED' });
    }
    const { envelopeId, signingUrl } = await ctx.integrations.eSignature.createEnvelope({
      kind: kind === 'CONTRACTOR' ? 'CONTRACTOR_AGREEMENT' : 'PRIVACY_ACKNOWLEDGEMENT',
      documentVersion: DOCUMENT_VERSIONS[kind],
      signer: { name: nurse.legalName, email: account.email },
      returnUrl: `${ctx.appBaseUrl}/nurse/onboarding`,
    });
    const row = await ctx.repos.agreements.insert({
      kind,
      nurseId: nurse.id,
      envelopeId,
      status: 'SENT',
      documentVersion: DOCUMENT_VERSIONS[kind],
      sentAt: ctx.now(),
      signedAt: null,
    });
    await audit(ctx, {
      action: 'agreement.envelope.created',
      entityType: kind === 'CONTRACTOR' ? 'ContractorAgreement' : 'PrivacyAcknowledgement',
      entityId: row.id,
      after: { envelopeId, status: 'SENT', documentVersion: row.documentVersion },
    });
    return { signingUrl };
  });
}

/** Pulls an envelope's status from the e-signature vendor (callback or polling). */
export async function syncEnvelope(ctx: ServiceContext, envelopeId: string): Promise<void> {
  await ctx.repos.transaction(async () => {
    const row = await ctx.repos.agreements.findByEnvelopeId(envelopeId);
    if (!row) throw new NotFoundError('envelope not found');
    const info = await ctx.integrations.eSignature.getEnvelope(envelopeId);
    if (info.status === row.status) return;
    const updated = await ctx.repos.agreements.update(row.id, {
      status: info.status,
      signedAt: info.signedAt,
    });
    await audit(ctx, {
      action: 'agreement.envelope.synced',
      entityType: row.kind === 'CONTRACTOR' ? 'ContractorAgreement' : 'PrivacyAcknowledgement',
      entityId: row.id,
      before: { status: row.status },
      after: { nurseId: row.nurseId, status: updated.status, signedAt: updated.signedAt },
    });
    if (updated.status === 'SIGNED') await tryAutoAdvance(ctx, row.nurseId);
  });
}

// ---------------------------------------------------------------------------
// Tax forms (N-2.5)
// ---------------------------------------------------------------------------

export async function uploadTaxForm(
  ctx: ServiceContext,
  input: TaxFormUploadInput,
  file: UploadedFile,
): Promise<{ documents: number; complete: boolean }> {
  checkFile(input, file);
  return ctx.repos.transaction(async () => {
    const nurse = await requireNurse(ctx);
    const id = randomUUID();
    const storageKey = `tax-forms/${nurse.id}/${id}.${EXTENSION[input.mimeType]}`;
    await ctx.integrations.fileStorage.putObject({
      key: storageKey,
      body: file.body,
      contentType: input.mimeType,
    });
    await ctx.repos.taxForms.insert({
      id,
      nurseId: nurse.id,
      storageKey,
      originalFilename: input.filename,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
      uploadedAt: ctx.now(),
      verifiedById: null,
      verifiedAt: null,
      rejectionReason: null,
    });
    await audit(ctx, {
      action: 'taxForms.document.uploaded',
      entityType: 'TaxFormDocument',
      entityId: id,
      after: { mimeType: input.mimeType, sizeBytes: input.sizeBytes },
    });
    const docs = await ctx.repos.taxForms.listByNurse(nurse.id);
    return { documents: docs.length, complete: nurse.taxFormsComplete };
  });
}

/** Master plan assumption 8: the package is complete after a staff check. */
export async function reviewTaxForms(
  ctx: ServiceContext,
  nurseId: string,
  input: { decision: 'VERIFY' | 'REJECT'; rejectionReason?: string | undefined },
): Promise<{ taxFormsComplete: boolean }> {
  requireCan(ctx, 'nurse.credential.verify', {});
  return ctx.repos.transaction(async () => {
    const nurse = await getNurseOrThrow(ctx, nurseId);
    const pending = (await ctx.repos.taxForms.listByNurse(nurseId)).filter(
      (d) => d.verifiedAt === null && d.rejectionReason === null,
    );
    if (pending.length === 0) throw new BlockedError('no tax forms awaiting review');
    const now = ctx.now();
    const staffId = ctx.principal.kind === 'staff' ? ctx.principal.staffUserId : null;
    for (const d of pending) {
      await ctx.repos.taxForms.update(
        d.id,
        input.decision === 'VERIFY'
          ? { verifiedAt: now, verifiedById: staffId }
          : { rejectionReason: input.rejectionReason ?? 'rejected' },
      );
    }
    if (input.decision === 'VERIFY' && !nurse.taxFormsComplete) {
      await ctx.repos.nurses.update(nurseId, { taxFormsComplete: true, taxFormsCompletedAt: now });
    }
    await audit(ctx, {
      action: input.decision === 'VERIFY' ? 'taxForms.verified' : 'taxForms.rejected',
      entityType: 'NurseProfile',
      entityId: nurseId,
      before: { taxFormsComplete: nurse.taxFormsComplete },
      after: {
        taxFormsComplete: input.decision === 'VERIFY' || nurse.taxFormsComplete,
        documents: pending.length,
      },
    });
    // N-2.5 / BR-12: a payout held for missing tax forms is released now.
    await recomputePayoutHoldsForNurse(ctx, nurseId);
    return { taxFormsComplete: input.decision === 'VERIFY' || nurse.taxFormsComplete };
  });
}

// ---------------------------------------------------------------------------
// Onboarding checklist (N-1.5, N-1.6) and alerts (N-2.3, N-2.4)
// ---------------------------------------------------------------------------

export type StepStatus = 'DONE' | 'TODO' | 'WAITING' | 'LOCKED';

export interface OnboardingDto {
  readonly stage: NurseStage;
  readonly assignable: boolean;
  readonly steps: readonly {
    readonly key: 'documents' | 'verification' | 'privacy' | 'contractor' | 'taxForms';
    readonly status: StepStatus;
    readonly canSign?: boolean;
  }[];
  readonly credentials: NurseCredentialDto[];
}

export async function getOnboarding(ctx: ServiceContext): Promise<OnboardingDto> {
  const nurse = await requireNurse(ctx);
  // Pull any envelope the nurse may have just signed (the vendor callback may lag).
  for (const a of await ctx.repos.agreements.listByNurse(nurse.id)) {
    if (a.envelopeId && (a.status === 'SENT' || a.status === 'VIEWED')) {
      await syncEnvelope(ctx, a.envelopeId);
    }
  }
  const fresh = await requireNurse(ctx);
  const credentials = await credentialDtos(ctx, fresh.id);
  const agreements = await ctx.repos.agreements.listByNurse(fresh.id);
  const signed = (kind: AgreementKind) =>
    signedSince(
      agreements.filter((a) => a.kind === kind),
      fresh.reactivatedAt,
    );
  const taxDocs = await ctx.repos.taxForms.listByNurse(fresh.id);

  const uploaded = credentials.every((c) => c.status !== 'MISSING' && c.status !== 'REJECTED');
  const verified = credentials.every((c) => c.status === 'VERIFIED' || c.status === 'EXPIRING');
  const signStep = (kind: AgreementKind) => {
    if (signed(kind)) return { status: 'DONE' as const, canSign: false };
    const open = SIGNABLE_STAGES[kind].includes(fresh.stage);
    return { status: open ? ('TODO' as const) : ('LOCKED' as const), canSign: open };
  };
  return {
    stage: fresh.stage,
    assignable: fresh.stage === 'BENCH_APPROVED',
    steps: [
      { key: 'documents', status: uploaded ? 'DONE' : 'TODO' },
      { key: 'verification', status: verified ? 'DONE' : uploaded ? 'WAITING' : 'LOCKED' },
      { key: 'privacy', ...signStep('PRIVACY') },
      { key: 'contractor', ...signStep('CONTRACTOR') },
      {
        key: 'taxForms',
        status: fresh.taxFormsComplete ? 'DONE' : taxDocs.length > 0 ? 'WAITING' : 'TODO',
      },
    ],
    credentials,
  };
}

export type NurseAlertDto =
  | {
      readonly kind: 'CREDENTIAL_EXPIRING';
      readonly credentialType: CredentialType;
      readonly threshold: number;
      readonly expiresOn: string;
      readonly at: string;
    }
  | {
      readonly kind: 'CREDENTIAL_EXPIRED' | 'CREDENTIAL_REJECTED';
      readonly credentialType: CredentialType;
      readonly message: string;
    }
  | { readonly kind: 'BENCH_HOLD' | 'INACTIVE'; readonly message: string }
  | { readonly kind: 'TAX_FORMS_INCOMPLETE'; readonly message: string };

/** N-2.3 (in-portal alerts) and N-2.4 (hold banner). */
export async function getAlerts(ctx: ServiceContext): Promise<NurseAlertDto[]> {
  const nurse = await requireNurse(ctx);
  const out: NurseAlertDto[] = [];
  if (nurse.stage === 'BENCH_HOLD' || nurse.stage === 'INACTIVE') {
    out.push({
      kind: nurse.stage,
      message:
        nurse.stage === 'BENCH_HOLD'
          ? 'You are on Bench Hold: new assignments are blocked.' +
            (nurse.benchHoldSource === 'CREDENTIAL_EXPIRY'
              ? ' An expired credential requires full re-credentialing: all four credentials must be re-verified, not just the expired one.'
              : '')
          : 'Your account is Inactive: new assignments are blocked.',
    });
  }
  for (const c of await ctx.repos.credentials.listByNurse(nurse.id)) {
    if (c.status === 'EXPIRED') {
      out.push({
        kind: 'CREDENTIAL_EXPIRED',
        credentialType: c.type,
        message: `Your ${c.type} credential has expired. Upload a renewed document.`,
      });
    }
    if (c.status === 'REJECTED' || (c.rejectionReason && c.status !== 'MISSING')) {
      out.push({
        kind: 'CREDENTIAL_REJECTED',
        credentialType: c.type,
        message: c.rejectionReason ?? 'Rejected by staff',
      });
    }
    for (const a of await ctx.repos.credentials.listAlerts(c.id)) {
      out.push({
        kind: 'CREDENTIAL_EXPIRING',
        credentialType: c.type,
        threshold: a.threshold,
        expiresOn: localOf(a.expiresOn),
        at: a.sentAt.toISOString(),
      });
    }
  }
  if (!nurse.taxFormsComplete && nurse.stage !== 'APPLIED') {
    out.push({ kind: 'TAX_FORMS_INCOMPLETE', message: PAYOUT_HOLD_MESSAGES.TAX_FORMS_INCOMPLETE });
  }
  return out;
}
