/**
 * Development seed (milestone M1). FICTIONAL DATA ONLY: names, emails (.test),
 * phone numbers (555-01xx) and addresses are made up. Never seed real people.
 *
 * Creates:
 *   - one staff user per role (6)
 *   - 2 households, each with a member (patient) and a family payer contact
 *   - 2 Active episodes (one round-the-clock), with the Contracted -> Active
 *     gate met: signed agreement, verified payment method, funded retainer
 *   - 10 nurses spread across all six nurse stages, with consistent
 *     credentials and agreements for their stage
 *   - config tables: zones, ZIP allowlist, holidays, business hours,
 *     complexity bands, Go-Live Gate board, system settings, checklist template
 *
 * Run on an empty, migrated database: `pnpm.cmd --filter @carebridge/db db:reset`
 * (drops, migrates and seeds) or `pnpm.cmd --filter @carebridge/db seed`.
 */
import {
  GO_LIVE_GATE_ITEMS,
  assertPhiStartupGate,
  defaultSystemSettingRows,
} from '@carebridge/domain';
import { createPrismaClient } from '../src/client.ts';
import type { Prisma } from '../src/generated/prisma/client.ts';
import type { GoLiveGateItemKey } from '../src/generated/prisma/enums.ts';
import { goLiveGateItemKey } from '../src/go-live-gate-keys.ts';
import { allocateRecordId } from '../src/record-ids.ts';
import { readSystemSettings } from '../src/settings.ts';

// Seeding fake data must never happen in a real-PHI environment.
assertPhiStartupGate(process.env.ALLOW_REAL_PHI);

const NOW = new Date();
const DAY = 24 * 60 * 60 * 1000;
const days = (n: number) => new Date(NOW.getTime() + n * DAY);
/** Date-only value (UTC midnight) n days from now, for @db.Date columns. */
const dateOnly = (n: number) => new Date(days(n).toISOString().slice(0, 10));

const db = createPrismaClient();

const ROLES = [
  { key: 'CLINICAL_EXEC', name: 'Clinical Executive' },
  { key: 'OPS_EXEC', name: 'Operations Executive' },
  { key: 'CARE_COORDINATOR', name: 'Care Coordinator' },
  { key: 'MEDICAL_ASSISTANT', name: 'Medical Assistant' },
  { key: 'BILLING', name: 'Billing' },
  { key: 'AUDITOR', name: 'Auditor' },
] as const;

const STAFF = [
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
] as const;

type Stage =
  'APPLIED' | 'CREDENTIALING' | 'CONTRACT_SENT' | 'BENCH_APPROVED' | 'BENCH_HOLD' | 'INACTIVE';
type Tier = 'RN' | 'LPN' | 'CNA';

const NURSES: {
  first: string;
  last: string;
  tier: Tier;
  stage: Stage;
  zone: 'North' | 'South';
  languages: string[];
  taxFormsComplete?: boolean;
}[] = [
  {
    first: 'Alice',
    last: 'Applicant',
    tier: 'RN',
    stage: 'APPLIED',
    zone: 'North',
    languages: ['en'],
  },
  {
    first: 'Aaron',
    last: 'Applicant',
    tier: 'CNA',
    stage: 'APPLIED',
    zone: 'South',
    languages: ['en', 'es'],
  },
  {
    first: 'Cathy',
    last: 'Credential',
    tier: 'LPN',
    stage: 'CREDENTIALING',
    zone: 'North',
    languages: ['en'],
  },
  {
    first: 'Carl',
    last: 'Credential',
    tier: 'RN',
    stage: 'CREDENTIALING',
    zone: 'South',
    languages: ['en', 'fr'],
  },
  {
    first: 'Connie',
    last: 'Contract',
    tier: 'CNA',
    stage: 'CONTRACT_SENT',
    zone: 'North',
    languages: ['en'],
  },
  {
    first: 'Bella',
    last: 'Bench',
    tier: 'RN',
    stage: 'BENCH_APPROVED',
    zone: 'North',
    languages: ['en'],
    taxFormsComplete: true,
  },
  {
    first: 'Ben',
    last: 'Bench',
    tier: 'LPN',
    stage: 'BENCH_APPROVED',
    zone: 'South',
    languages: ['en', 'es'],
    taxFormsComplete: true,
  },
  // Bench approved but tax forms outstanding: payouts will be held (BR-12) once M7 exists.
  {
    first: 'Bianca',
    last: 'Bench',
    tier: 'CNA',
    stage: 'BENCH_APPROVED',
    zone: 'North',
    languages: ['en'],
    taxFormsComplete: false,
  },
  {
    first: 'Harry',
    last: 'Hold',
    tier: 'RN',
    stage: 'BENCH_HOLD',
    zone: 'South',
    languages: ['en'],
    taxFormsComplete: true,
  },
  {
    first: 'Ivy',
    last: 'Inactive',
    tier: 'LPN',
    stage: 'INACTIVE',
    zone: 'North',
    languages: ['en'],
    taxFormsComplete: true,
  },
];

const CREDENTIAL_TYPES = ['LICENCE', 'CPR', 'TB', 'BACKGROUND'] as const;

async function main() {
  const existing = await db.staffUser.count();
  if (existing > 0) {
    console.log(`Database already has ${existing} staff users; refusing to seed twice.`);
    console.log('Run `pnpm.cmd --filter @carebridge/db db:reset` for a fresh seeded database.');
    return;
  }

  await db.$transaction(
    async (tx) => {
      // --- System settings first: everything below reads them back ------------
      // Defaults come from @carebridge/domain; at runtime SystemSetting is the
      // source of truth and nothing hard-codes the business time zone.
      await tx.systemSetting.createMany({
        data: defaultSystemSettingRows().map((row) => ({
          ...row,
          value: row.value as Prisma.InputJsonValue,
        })),
      });
      const settings = await readSystemSettings(tx);
      const businessTimeZone = settings.businessTimeZone;

      // --- Config -----------------------------------------------------------
      const [north, south] = await Promise.all(
        ['North', 'South'].map((name) =>
          tx.zone.create({ data: { name, description: `${name} service zone (fictional)` } }),
        ),
      );
      if (!north || !south) throw new Error('zones not created');
      const zoneId = (z: 'North' | 'South') => (z === 'North' ? north.id : south.id);

      await tx.zipAllowlist.createMany({
        data: [
          { postalCode: '10001', zoneId: north.id },
          { postalCode: '10002', zoneId: north.id },
          { postalCode: '10003', zoneId: south.id },
          { postalCode: '10004', zoneId: south.id },
        ],
      });

      await tx.holidayCalendar.createMany({
        data: [
          ['2026-12-25', 'Christmas Day'],
          ['2027-01-01', "New Year's Day"],
          ['2027-01-18', 'Martin Luther King Jr. Day'],
          ['2027-02-15', "Presidents' Day"],
          ['2027-05-31', 'Memorial Day'],
          ['2027-06-18', 'Juneteenth (observed)'],
          ['2027-07-05', 'Independence Day (observed)'],
          ['2027-09-06', 'Labor Day'],
          ['2027-11-25', 'Thanksgiving Day'],
          ['2027-12-24', 'Christmas Day (observed)'],
        ].map(([date, name]) => ({ date: new Date(date as string), name: name as string })),
      });

      await tx.businessHoursCalendar.createMany({
        data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) =>
          dayOfWeek <= 5
            ? {
                dayOfWeek,
                isOpen: true,
                opensAtMin: 8 * 60,
                closesAtMin: 18 * 60,
                timeZone: businessTimeZone,
              }
            : { dayOfWeek, isOpen: false, timeZone: businessTimeZone },
        ),
      });

      await tx.complexityBandConfig.createMany({
        data: [
          {
            band: 'GREEN',
            label: 'Green',
            description: 'Standard coordination needs',
            sortOrder: 1,
          },
          {
            band: 'YELLOW',
            label: 'Yellow',
            description: 'Elevated coordination needs',
            sortOrder: 2,
          },
          { band: 'RED', label: 'Red', description: 'High coordination needs', sortOrder: 3 },
        ],
      });

      await tx.goLiveGate.createMany({
        data: GO_LIVE_GATE_ITEMS.map((item) => ({
          itemKey: goLiveGateItemKey(item) as GoLiveGateItemKey,
          label: item.replaceAll('-', ' '),
          status: 'NOT_STARTED' as const,
        })),
      });

      await tx.checklistTemplate.create({
        data: {
          name: 'Standard shift',
          items: [
            { key: 'arrival-check', label: 'Arrived and checked in with the household' },
            { key: 'home-safety', label: 'Walk-through: exits, hazards, emergency contacts' },
            { key: 'handover', label: 'Handover to relief nurse completed' },
          ],
        },
      });

      // --- Staff ------------------------------------------------------------
      const roles = new Map<string, string>();
      for (const r of ROLES) {
        const role = await tx.role.create({ data: { key: r.key, name: r.name } });
        roles.set(r.key, role.id);
      }
      const staff = new Map<string, string>();
      for (const s of STAFF) {
        const user = await tx.staffUser.create({
          data: {
            email: s.email,
            firstName: s.firstName,
            lastName: s.lastName,
            status: 'ACTIVE',
            roles: { create: { roleId: roles.get(s.role) as string } },
          },
        });
        staff.set(s.role, user.id);
      }
      const clinicalExecId = staff.get('CLINICAL_EXEC') as string;
      const coordinatorId = staff.get('CARE_COORDINATOR') as string;

      // --- Households and episodes -----------------------------------------
      const households = [
        {
          name: 'Example household A',
          addressLine1: '100 Example Street',
          city: 'Sampletown',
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
          payer: {
            firstName: 'Paul',
            lastName: 'Sample',
            relationship: 'Son',
            email: 'paul.sample@family.test',
            phone: '+1-555-0101',
          },
          intensity: 'ROUND_THE_CLOCK' as const,
          band: 'YELLOW' as const,
          retainerCents: 2_500_000,
          instructions:
            'Use side entrance. Small dog, friendly. Park on the street, not in the driveway.',
        },
        {
          name: 'Example household B',
          addressLine1: '200 Example Avenue',
          city: 'Sampletown',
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
          payer: {
            firstName: 'Diane',
            lastName: 'Demo',
            relationship: 'Daughter',
            email: 'diane.demo@family.test',
            phone: '+1-555-0102',
          },
          intensity: 'SCHEDULED_HOURS' as const,
          band: 'GREEN' as const,
          retainerCents: 800_000,
          instructions: 'Buzz apartment 4B. Building concierge holds a spare key.',
        },
      ];

      for (const h of households) {
        const household = await tx.household.create({
          data: {
            name: h.name,
            addressLine1: h.addressLine1,
            city: h.city,
            region: 'NY',
            postalCode: h.postalCode,
            latitude: h.latitude,
            longitude: h.longitude,
            timeZone: businessTimeZone,
          },
        });
        const member = await tx.member.create({ data: { householdId: household.id, ...h.member } });
        const payerAccount = await tx.portalAccount.create({
          data: {
            type: 'FAMILY',
            email: h.payer.email,
            emailVerifiedAt: days(-40),
            status: 'ACTIVE',
          },
        });
        const payer = await tx.familyPayerContact.create({
          data: {
            householdId: household.id,
            portalAccountId: payerAccount.id,
            ...h.payer,
            isPrimaryPayer: true,
            emailConsent: true,
            emailConsentAt: days(-40),
            smsConsent: true,
            smsConsentAt: days(-40),
            paymentMethodReference: `fake-pm-${h.member.workingId}`,
            paymentMethodVerifiedAt: days(-35),
          },
        });

        const episodeCode = await allocateRecordId(tx, 'episode', businessTimeZone, NOW);
        const episode = await tx.episode.create({
          data: {
            episodeCode,
            householdId: household.id,
            memberId: member.id,
            stage: 'ACTIVE',
            stageChangedAt: days(-30),
            complexityBand: h.band,
            serviceLine: 'Private duty nursing',
            intensity: h.intensity,
            coordinatorId,
            timeZone: businessTimeZone,
            operationalInstructions: h.instructions,
            startDate: dateOnly(-30),
            carePlanCreated: true,
            carePlanCreatedAt: days(-31),
            questionnaireCompleted: true,
            questionnaireCompletedAt: days(-33),
            channel: { create: {} },
          },
        });

        await tx.agreement.create({
          data: {
            episodeId: episode.id,
            signedByContactId: payer.id,
            envelopeId: `fake-env-agreement-${episodeCode}`,
            status: 'SIGNED',
            documentVersion: 'family-agreement-v1',
            sentAt: days(-34),
            signedAt: days(-33),
          },
        });

        const wallet = await tx.retainerWallet.create({
          data: { episodeId: episode.id, targetBalanceCents: h.retainerCents },
        });
        const payment = await tx.payment.create({
          data: {
            episodeId: episode.id,
            walletId: wallet.id,
            payerContactId: payer.id,
            method: 'ACH',
            status: 'SUCCEEDED',
            amountCents: h.retainerCents,
            processorReference: `fake-pay-${episodeCode}`,
            receivedAt: days(-32),
          },
        });
        await tx.ledgerEntry.create({
          data: {
            walletId: wallet.id,
            kind: 'DEPOSIT',
            amountCents: h.retainerCents,
            occurredAt: days(-32),
            paymentId: payment.id,
            memo: 'Initial retainer (seed)',
            createdById: staff.get('BILLING') as string,
          },
        });
      }

      // --- Nurses -----------------------------------------------------------
      for (const [i, n] of NURSES.entries()) {
        const seq = String(i + 1).padStart(2, '0');
        const account = await tx.portalAccount.create({
          data: {
            type: 'NURSE',
            email: `${n.first.toLowerCase()}.${n.last.toLowerCase()}@nurse.test`,
            phone: `+1-555-01${seq}`,
            emailVerifiedAt: days(-60),
            status: n.stage === 'INACTIVE' ? 'DISABLED' : 'ACTIVE',
          },
        });
        const nurse = await tx.nurseProfile.create({
          data: {
            portalAccountId: account.id,
            legalName: `${n.first} ${n.last}`,
            displayName: n.first,
            roleTier: n.tier,
            stage: n.stage,
            stageChangedAt: days(-10),
            zoneId: zoneId(n.zone),
            languages: n.languages,
            specialties: [],
            availability: [
              { day: 1, from: '08:00', to: '20:00' },
              { day: 3, from: '08:00', to: '20:00' },
              { day: 5, from: '08:00', to: '20:00' },
            ],
            hourlyRateCents: n.tier === 'RN' ? 5500 : n.tier === 'LPN' ? 4000 : 2600,
            taxFormsComplete: n.taxFormsComplete ?? false,
            // Harry's hold came from his CPR expiring (BR-3), three days ago.
            benchHoldSource: n.stage === 'BENCH_HOLD' ? 'CREDENTIAL_EXPIRY' : null,
            benchHoldStartedAt: n.stage === 'BENCH_HOLD' ? days(-3) : null,
            taxFormsCompletedAt: n.taxFormsComplete ? days(-20) : null,
            benchHoldReason:
              n.stage === 'BENCH_HOLD'
                ? 'CPR certification expired; full re-credentialing required'
                : n.stage === 'INACTIVE'
                  ? 'Set inactive by executive decision'
                  : null,
          },
        });

        for (const type of CREDENTIAL_TYPES) {
          await tx.credential.create({
            data: credentialFor(nurse.id, n.stage, type, i, clinicalExecId),
          });
        }

        const signedStages: Stage[] = ['BENCH_APPROVED', 'BENCH_HOLD', 'INACTIVE'];
        if (n.stage === 'CONTRACT_SENT' || signedStages.includes(n.stage)) {
          const signed = signedStages.includes(n.stage);
          const envelope = {
            nurseId: nurse.id,
            status: signed ? ('SIGNED' as const) : ('SENT' as const),
            sentAt: days(-15),
            signedAt: signed ? days(-14) : null,
          };
          await tx.contractorAgreement.create({
            data: {
              ...envelope,
              envelopeId: `fake-env-contractor-${seq}`,
              documentVersion: 'contractor-v1',
            },
          });
          await tx.privacyAcknowledgement.create({
            data: {
              ...envelope,
              envelopeId: `fake-env-privacy-${seq}`,
              documentVersion: 'privacy-v1',
            },
          });
        }
      }
    },
    { timeout: 60_000 },
  );

  console.log('Seed complete:', {
    staffUsers: await db.staffUser.count(),
    households: await db.household.count(),
    episodes: await db.episode.findMany({
      select: { episodeCode: true, stage: true, intensity: true },
    }),
    nursesByStage: await db.nurseProfile.groupBy({
      by: ['stage'],
      _count: true,
      orderBy: { stage: 'asc' },
    }),
  });
}

/** Credential state consistent with the nurse's stage. */
function credentialFor(
  nurseId: string,
  stage: Stage,
  type: (typeof CREDENTIAL_TYPES)[number],
  index: number,
  verifierId: string,
) {
  const verified = {
    nurseId,
    type,
    status: 'VERIFIED' as const,
    issuedOn: dateOnly(-300),
    expiresOn: dateOnly(400 + index * 10),
    verifiedById: verifierId,
    verifiedAt: days(-20),
  };
  switch (stage) {
    case 'APPLIED':
      return { nurseId, type, status: 'MISSING' as const };
    case 'CREDENTIALING':
      // Licence and CPR uploaded, awaiting staff verification; TB and background missing.
      return type === 'LICENCE' || type === 'CPR'
        ? {
            nurseId,
            type,
            status: 'SUBMITTED' as const,
            issuedOn: dateOnly(-200),
            expiresOn: dateOnly(500),
          }
        : { nurseId, type, status: 'MISSING' as const };
    case 'CONTRACT_SENT':
    case 'INACTIVE':
      return verified;
    case 'BENCH_APPROVED':
      // One nurse has a licence expiring in ~45 days, inside the 60-day alert window.
      return index === 5 && type === 'LICENCE'
        ? { ...verified, status: 'EXPIRING' as const, expiresOn: dateOnly(45) }
        : verified;
    case 'BENCH_HOLD':
      return type === 'CPR'
        ? {
            ...verified,
            status: 'EXPIRED' as const,
            issuedOn: dateOnly(-730),
            expiresOn: dateOnly(-3),
          }
        : verified;
  }
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
