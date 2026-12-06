/**
 * Development and test seed, written through the raw tables (./tables.ts) so
 * the same data lands in memory or in Postgres. FICTIONAL DATA ONLY (names,
 * .test emails, 555-01xx phones, made-up addresses). Mirrors
 * packages/db/prisma/seed.ts (the `prisma db seed` of a local database):
 * one staff user per role, 2 households with Active episodes (one
 * round-the-clock), 10 nurses across all stages, zones, the checklist
 * template and the SystemSetting defaults (currency PKR, owner decision
 * 2026-11-28).
 *
 * Seeded accounts all share one development password and (once Stage 2's
 * auth is on) a known development TOTP secret, so local sign-in and the e2e
 * suite work. Never used with ALLOW_REAL_PHI=true (the caller checks).
 */
import {
  CREDENTIAL_TYPES,
  addDays,
  defaultSystemSettingRows,
  formatEpisodeId,
  localDateInZone,
  type CredentialStatus,
  type CredentialType,
  type NurseRoleTier,
  type NurseStage,
  type RoleKey,
} from '@carebridge/domain';
import type { DataTables } from './tables.ts';

export interface SeedAuth {
  /** Hash of the shared development password. */
  readonly passwordHash: string;
  /** Encrypted development TOTP secret (MFA enrolled). */
  readonly mfaSecretEnc: string;
}

export const SEED_STAFF: readonly {
  role: RoleKey;
  firstName: string;
  lastName: string;
  email: string;
}[] = [
  {
    role: 'CLINICAL_EXEC',
    firstName: 'Clara',
    lastName: 'Exec',
    email: 'clinical.exec@carebridge.test',
  },
  { role: 'OPS_EXEC', firstName: 'Oscar', lastName: 'Exec', email: 'ops.exec@carebridge.test' },
  {
    role: 'CARE_COORDINATOR',
    firstName: 'Cora',
    lastName: 'Coordinator',
    email: 'coordinator@carebridge.test',
  },
  {
    role: 'MEDICAL_ASSISTANT',
    firstName: 'Max',
    lastName: 'Assistant',
    email: 'med.assistant@carebridge.test',
  },
  { role: 'BILLING', firstName: 'Bill', lastName: 'Ledger', email: 'billing@carebridge.test' },
  { role: 'AUDITOR', firstName: 'Audrey', lastName: 'Review', email: 'auditor@carebridge.test' },
];

export const SEED_NURSES: readonly {
  first: string;
  last: string;
  tier: NurseRoleTier;
  stage: NurseStage;
  zone: 'North' | 'South';
  taxFormsComplete?: boolean;
}[] = [
  { first: 'Alice', last: 'Applicant', tier: 'RN', stage: 'APPLIED', zone: 'North' },
  { first: 'Aaron', last: 'Applicant', tier: 'CNA', stage: 'APPLIED', zone: 'South' },
  { first: 'Cathy', last: 'Credential', tier: 'LPN', stage: 'CREDENTIALING', zone: 'North' },
  { first: 'Carl', last: 'Credential', tier: 'RN', stage: 'CREDENTIALING', zone: 'South' },
  { first: 'Connie', last: 'Contract', tier: 'CNA', stage: 'CONTRACT_SENT', zone: 'North' },
  {
    first: 'Bella',
    last: 'Bench',
    tier: 'RN',
    stage: 'BENCH_APPROVED',
    zone: 'North',
    taxFormsComplete: true,
  },
  {
    first: 'Ben',
    last: 'Bench',
    tier: 'LPN',
    stage: 'BENCH_APPROVED',
    zone: 'South',
    taxFormsComplete: true,
  },
  {
    first: 'Bianca',
    last: 'Bench',
    tier: 'CNA',
    stage: 'BENCH_APPROVED',
    zone: 'North',
    taxFormsComplete: false,
  },
  {
    first: 'Harry',
    last: 'Hold',
    tier: 'RN',
    stage: 'BENCH_HOLD',
    zone: 'South',
    taxFormsComplete: true,
  },
  {
    first: 'Ivy',
    last: 'Inactive',
    tier: 'LPN',
    stage: 'INACTIVE',
    zone: 'North',
    taxFormsComplete: true,
  },
];

export const SEED_EPISODES = [
  {
    household: 'Example household A',
    addressLine1: '100 Example Street',
    postalCode: '10001',
    latitude: 40.7506,
    longitude: -73.9972,
    member: {
      firstName: 'Margaret',
      lastName: 'Sample',
      displayName: 'Margaret',
      maskedName: 'M. S.',
      workingId: 'MBR-0001',
    },
    instructions:
      'Use side entrance. Small dog, friendly. Park on the street, not in the driveway.',
  },
  {
    household: 'Example household B',
    addressLine1: '200 Example Avenue',
    postalCode: '10003',
    latitude: 40.7317,
    longitude: -73.9891,
    member: {
      firstName: 'Walter',
      lastName: 'Demo',
      displayName: 'Walter',
      maskedName: 'W. D.',
      workingId: 'MBR-0002',
    },
    instructions: 'Buzz apartment 4B. Building concierge holds a spare key.',
  },
] as const;

const DAY = 86_400_000;

export async function seedDevelopmentData(
  t: DataTables,
  now: Date,
  auth: SeedAuth | null,
): Promise<void> {
  const days = (n: number) => new Date(now.getTime() + n * DAY);

  for (const row of defaultSystemSettingRows()) await t.settings.upsert(row);
  const timeZone = String(
    (await t.settings.list()).find((r) => r.key === 'business.timeZone')?.value,
  );
  const today = localDateInZone(now, timeZone);
  const dateOnly = (n: number) => new Date(`${addDays(today, n)}T00:00:00Z`);

  const zones = {
    North: (await t.zones.insert({ name: 'North' })).id,
    South: (await t.zones.insert({ name: 'South' })).id,
  };
  await t.checklistTemplates.insert({
    name: 'Standard shift',
    version: 1,
    items: [
      { key: 'arrival-check', label: 'Arrived and checked in with the household' },
      { key: 'home-safety', label: 'Walk-through: exits, hazards, emergency contacts' },
      { key: 'handover', label: 'Handover to relief nurse completed' },
    ],
  });

  const authFields = {
    passwordHash: auth?.passwordHash ?? null,
    mfaSecretEnc: auth?.mfaSecretEnc ?? null,
    mfaEnabledAt: auth ? days(-60) : null,
    mfaLastStep: null,
    failedLoginCount: 0,
    lockedUntil: null,
    lastLoginAt: null,
  };

  const staffIds = new Map<RoleKey, string>();
  for (const s of SEED_STAFF) {
    const row = await t.staffUsers.insert({
      email: s.email,
      firstName: s.firstName,
      lastName: s.lastName,
      status: 'ACTIVE',
      roles: [s.role],
      deletedAt: null,
      ...authFields,
    });
    staffIds.set(s.role, row.id);
  }
  const coordinatorId = staffIds.get('CARE_COORDINATOR') as string;
  const clinicalExecId = staffIds.get('CLINICAL_EXEC') as string;

  for (const [i, e] of SEED_EPISODES.entries()) {
    const household = await t.households.insert({
      name: e.household,
      addressLine1: e.addressLine1,
      addressLine2: null,
      city: 'Sampletown',
      region: 'NY',
      postalCode: e.postalCode,
      latitude: e.latitude,
      longitude: e.longitude,
      timeZone,
    });
    const member = await t.members.insert({ householdId: household.id, ...e.member });
    const episode = await t.episodes.insert({
      episodeCode: formatEpisodeId(Number(today.slice(0, 4)), i + 1),
      householdId: household.id,
      memberId: member.id,
      stage: 'ACTIVE',
      coordinatorId,
      timeZone,
      operationalInstructions: e.instructions,
      carePlanCreated: true,
      legalHold: false,
    });
    await t.channels.insert({ episodeId: episode.id });
  }

  for (const [i, n] of SEED_NURSES.entries()) {
    const seq = String(i + 1).padStart(2, '0');
    const account = await t.portalAccounts.insert({
      type: 'NURSE',
      email: `${n.first.toLowerCase()}.${n.last.toLowerCase()}@nurse.test`,
      emailVerifiedAt: days(-60),
      pendingEmail: null,
      phone: `+1-555-01${seq}`,
      status: n.stage === 'INACTIVE' ? 'DISABLED' : 'ACTIVE',
      emailConsent: true,
      emailConsentAt: days(-60),
      smsConsent: false,
      smsConsentAt: null,
      deletedAt: null,
      ...authFields,
    });
    const hold = n.stage === 'BENCH_HOLD';
    const nurse = await t.nurses.insert({
      portalAccountId: account.id,
      legalName: `${n.first} ${n.last}`,
      displayName: n.first,
      roleTier: n.tier,
      stage: n.stage,
      stageChangedAt: days(-10),
      zoneId: zones[n.zone],
      languages: ['en'],
      specialties: [],
      availability: [
        { day: 1, from: '08:00', to: '20:00' },
        { day: 3, from: '08:00', to: '20:00' },
        { day: 5, from: '08:00', to: '20:00' },
      ],
      hourlyRateCents: n.tier === 'RN' ? 5500 : n.tier === 'LPN' ? 4000 : 2600,
      taxFormsComplete: n.taxFormsComplete ?? false,
      taxFormsCompletedAt: n.taxFormsComplete ? days(-20) : null,
      benchHoldReason: hold
        ? 'CPR certification expired; full re-credentialing required'
        : n.stage === 'INACTIVE'
          ? 'Set inactive by executive decision'
          : null,
      benchHoldSource: hold ? 'CREDENTIAL_EXPIRY' : null,
      benchHoldStartedAt: hold ? days(-3) : null,
      benchHoldLiftReason: null,
      benchHoldLiftRequires: [],
      reactivatedAt: null,
      deletedAt: null,
    });

    for (const type of CREDENTIAL_TYPES) {
      const c = credentialFor(n.stage, type, i);
      const cred = await t.credentials.insert({
        nurseId: nurse.id,
        type,
        status: c.status,
        issuedOn: c.issued === null ? null : dateOnly(c.issued),
        expiresOn: c.expires === null ? null : dateOnly(c.expires),
        verifiedById: c.verified ? clinicalExecId : null,
        verifiedAt: c.verified ? days(-20) : null,
        rejectionReason: null,
      });
      if (c.status !== 'MISSING' && c.issued !== null && c.expires !== null) {
        const ext = 'pdf';
        await t.credentialDocuments.insert({
          credentialId: cred.id,
          storageKey: `credentials/${nurse.id}/${cred.id}/seed.${ext}`,
          originalFilename: `${type.toLowerCase()}.${ext}`,
          mimeType: 'application/pdf',
          sizeBytes: 1024,
          issuedOn: dateOnly(c.issued),
          expiresOn: dateOnly(c.expires),
          uploadedAt: days(-25),
          reviewedAt: c.verified ? days(-20) : null,
        });
      }
    }

    const signed = ['BENCH_APPROVED', 'BENCH_HOLD', 'INACTIVE'].includes(n.stage);
    if (signed || n.stage === 'CONTRACT_SENT') {
      for (const kind of ['CONTRACTOR', 'PRIVACY'] as const) {
        await t.agreements.insert({
          kind,
          nurseId: nurse.id,
          envelopeId: `seed-env-${kind.toLowerCase()}-${seq}`,
          status: signed ? 'SIGNED' : kind === 'PRIVACY' ? 'SIGNED' : 'NOT_SENT',
          documentVersion: kind === 'CONTRACTOR' ? 'contractor-v1' : 'privacy-v1',
          sentAt: signed ? days(-15) : null,
          signedAt: signed || kind === 'PRIVACY' ? days(-14) : null,
        });
      }
    }
  }
}

/** Credential state consistent with the stage (relative days from today). */
function credentialFor(
  stage: NurseStage,
  type: CredentialType,
  index: number,
): { status: CredentialStatus; issued: number | null; expires: number | null; verified: boolean } {
  const verified = {
    status: 'VERIFIED' as const,
    issued: -300,
    expires: 400 + index * 10,
    verified: true,
  };
  switch (stage) {
    case 'APPLIED':
      return { status: 'MISSING', issued: null, expires: null, verified: false };
    case 'CREDENTIALING':
      // All four uploaded (the Applied -> Credentialing gate); licence and CPR verified so far.
      return type === 'LICENCE' || type === 'CPR'
        ? verified
        : { status: 'SUBMITTED', issued: -200, expires: 500, verified: false };
    case 'CONTRACT_SENT':
    case 'INACTIVE':
      return verified;
    case 'BENCH_APPROVED':
      // Bella's licence expires in ~45 days, inside the 60-day alert window.
      return index === 5 && type === 'LICENCE'
        ? { ...verified, status: 'EXPIRING', expires: 45 }
        : verified;
    case 'BENCH_HOLD':
      return type === 'CPR'
        ? { ...verified, status: 'EXPIRED', issued: -730, expires: -3 }
        : verified;
  }
}

/**
 * A local database seeded by `prisma db seed` (packages/db) holds the same
 * fictional people without passwords. This gives exactly those seeded
 * accounts the development sign-in credentials, and only while they have no
 * password yet. Development and test only: the caller passes `auth` only
 * outside production.
 */
export async function applyDevelopmentSignIn(t: DataTables, auth: SeedAuth): Promise<void> {
  const fields = {
    passwordHash: auth.passwordHash,
    mfaSecretEnc: auth.mfaSecretEnc,
    mfaEnabledAt: new Date(),
  };
  const staffEmails = new Set(SEED_STAFF.map((s) => s.email));
  for (const s of await t.staffUsers.all()) {
    if (staffEmails.has(s.email) && s.passwordHash === null)
      await t.staffUsers.update(s.id, fields);
  }
  const nurseEmails = new Set(
    SEED_NURSES.map((n) => `${n.first.toLowerCase()}.${n.last.toLowerCase()}@nurse.test`),
  );
  for (const a of await t.portalAccounts.all()) {
    if (nurseEmails.has(a.email) && a.passwordHash === null) {
      await t.portalAccounts.update(a.id, fields);
    }
  }
}
