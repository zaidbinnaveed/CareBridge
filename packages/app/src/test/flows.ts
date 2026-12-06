/** Multi-step flows shared by the service tests. */
import { CREDENTIAL_TYPES } from '@carebridge/domain';
import * as onboarding from '../services/onboarding.ts';
import * as shifts from '../services/shifts.ts';
import { HOUR, PDF, type Harness } from './harness.ts';

/** A new applicant (sign-up itself is covered by the auth tests). */
export async function createApplicant(
  h: Harness,
  displayName: string,
  tier: 'RN' | 'LPN' | 'CNA' = 'RN',
) {
  const account = await h.tables.portalAccounts.insert({
    type: 'NURSE',
    email: `${displayName.toLowerCase()}@nurse.test`,
    emailVerifiedAt: h.now,
    pendingEmail: null,
    phone: null,
    status: 'ACTIVE',
    passwordHash: null,
    mfaSecretEnc: null,
    mfaEnabledAt: null,
    mfaLastStep: null,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
    emailConsent: true,
    emailConsentAt: h.now,
    smsConsent: false,
    smsConsentAt: null,
    deletedAt: null,
  });
  const nurse = await h.tables.nurses.insert({
    portalAccountId: account.id,
    legalName: `${displayName} Newcomer`,
    displayName,
    roleTier: tier,
    stage: 'APPLIED',
    stageChangedAt: h.now,
    zoneId: null,
    languages: ['en'],
    specialties: [],
    availability: [],
    hourlyRateCents: null,
    taxFormsComplete: false,
    taxFormsCompletedAt: null,
    benchHoldReason: null,
    benchHoldSource: null,
    benchHoldStartedAt: null,
    benchHoldLiftReason: null,
    benchHoldLiftRequires: [],
    reactivatedAt: null,
    deletedAt: null,
  });
  return nurse;
}

export const upload = (type: (typeof CREDENTIAL_TYPES)[number], expiresOn = '2028-06-30') => ({
  type,
  issuedOn: '2026-01-15',
  expiresOn,
  mimeType: 'application/pdf' as const,
  sizeBytes: PDF.byteLength,
  filename: `${type.toLowerCase()}.pdf`,
});

export const envelopeOf = (url: string) => url.split('/').at(-1) as string;

/** Drives a fresh applicant all the way to Bench Approved. */
export async function onboardToBench(
  h: Harness,
  displayName: string,
  tier: 'RN' | 'LPN' | 'CNA' = 'RN',
) {
  const n = await createApplicant(h, displayName, tier);
  const me = await h.nurse(displayName);
  for (const type of CREDENTIAL_TYPES) {
    await onboarding.uploadCredentialDocument(me, upload(type), { body: PDF });
  }
  for (const type of CREDENTIAL_TYPES) {
    await onboarding.reviewCredential(h.staff('CLINICAL_EXEC'), n.id, type, { decision: 'VERIFY' });
  }
  for (const kind of ['PRIVACY', 'CONTRACTOR'] as const) {
    const { signingUrl } = await onboarding.startSigning(me, kind);
    h.fakes.eSignature.simulateSigned(envelopeOf(signingUrl));
    await onboarding.syncEnvelope(h.system('esign-callback'), envelopeOf(signingUrl));
  }
  return n;
}

export const iso = (d: Date) => d.toISOString();

/** Coordinator creates a shift on episode A (or B) and assigns it. */
export async function assignedShift(
  h: Harness,
  nurse: string,
  opts: { startInMs?: number; hours?: number; episode?: 0 | 1; replacementRequired?: boolean } = {},
) {
  const cc = h.staff('CARE_COORDINATOR');
  const n = (await h.nurseByName(nurse))!;
  const start = new Date(h.now.getTime() + (opts.startInMs ?? 0));
  const shift = await shifts.createShift(cc, {
    episodeId: (await h.episodes())[opts.episode ?? 0]!.id,
    roleTier: n.roleTier,
    startsAt: iso(start),
    endsAt: iso(new Date(start.getTime() + (opts.hours ?? 12) * HOUR)),
    replacementRequired: opts.replacementRequired ?? false,
  });
  await shifts.assignShift(cc, shift.id, { nurseId: n.id, acknowledgeFatigueWarning: true });
  return shift;
}
