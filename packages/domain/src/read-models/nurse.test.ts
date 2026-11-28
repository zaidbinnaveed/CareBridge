import { describe, expect, it } from 'vitest';
import { CLINICAL_KEYWORDS, clinicalKeywordsInIdentifier } from '../privacy/clinical-keywords.ts';
import {
  toNurseChannelMessageDto,
  toNurseCredentialDto,
  toNursePayoutDto,
  toNurseProfileDto,
  toNurseShiftDetailDto,
  toNurseShiftSummaryDto,
  toNurseTimesheetDto,
  type NurseChannelMessageSource,
  type NurseCredentialSource,
  type NursePayoutSource,
  type NurseProfileSource,
  type NurseShiftSource,
  type NurseTimesheetSource,
} from './nurse.ts';

// Privacy boundary #3 and acceptance criterion 2: no clinical fields in any
// nurse API response, verified by a schema test on the DTOs.

const POISON = 'POISON-must-not-appear';

/** Clinical and sensitive fields an over-wide database row might carry. */
const CLINICAL_AND_SENSITIVE = {
  diagnosis: POISON,
  primaryDiagnosis: POISON,
  medications: [POISON],
  vitals: { bloodPressure: POISON },
  allergies: POISON,
  labResults: POISON,
  clinicalNotes: POISON,
  carePlanText: POISON,
  treatment: POISON,
  // Sensitive but non-clinical: still not for the nurse.
  lastName: POISON,
  firstName: POISON,
  legalHold: POISON,
  passwordHash: POISON,
  mfaEnabledAt: POISON,
  storageKey: POISON,
  retainerBalanceCents: POISON,
  paymentMethodReference: POISON,
  email: POISON,
};

/** Adds the poisoned fields to an object and to every nested plain object/array element. */
function poison<T>(value: T): T {
  if (Array.isArray(value)) return value.map(poison) as T;
  if (value instanceof Date || value === null || typeof value !== 'object') return value;
  const out: Record<string, unknown> = { ...CLINICAL_AND_SENSITIVE };
  for (const [k, v] of Object.entries(value)) out[k] = poison(v);
  return out as T;
}

/** All key paths in a JSON-like value, arrays collapsed to []. */
function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.length ? keyPaths(value[0], `${prefix}[]`) : [];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return [path, ...keyPaths(v, path)];
  });
}

const t = (iso: string) => new Date(iso);

const profile: NurseProfileSource = {
  id: 'n-1',
  legalName: 'Bella Bench',
  displayName: 'Bella',
  roleTier: 'RN',
  stage: 'BENCH_HOLD',
  languages: ['en', 'ur'],
  specialties: [],
  availability: [{ day: 1, from: '08:00', to: '20:00', extra: POISON }, 'junk'],
  taxFormsComplete: true,
  benchHoldReason: 'CPR certification expired',
  zone: { name: 'North' },
  portalAccount: {
    email: 'bella@nurse.test',
    phone: '+1-555-0106',
    pendingEmail: null,
    emailConsent: true,
    smsConsent: false,
  },
};

const credential: NurseCredentialSource = {
  type: 'CPR',
  status: 'VERIFIED',
  issuedOn: t('2026-01-01T00:00:00Z'),
  expiresOn: t('2028-01-01T00:00:00Z'),
  rejectionReason: null,
  renewalPending: false,
  documents: [
    {
      id: 'd-1',
      originalFilename: 'cpr.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 1024,
      uploadedAt: t('2026-01-02T00:00:00Z'),
    },
  ],
};

const shift: NurseShiftSource = {
  id: 's-1',
  startsAt: t('2027-03-10T03:00:00Z'),
  endsAt: t('2027-03-10T15:00:00Z'),
  roleTier: 'RN',
  status: 'SCHEDULED',
  replacementRequired: true,
  assignmentStatus: 'ASSIGNED',
  checklistItems: [
    { key: 'arrival-check', label: 'Arrived' },
    { key: 'handover', label: 'Handover' },
  ],
  completedItemKeys: ['arrival-check'],
  episode: {
    id: 'ep-1',
    timeZone: 'Asia/Karachi',
    operationalInstructions: 'Use side entrance.',
    member: { displayName: 'Margaret', workingId: 'MBR-0001' },
    household: {
      addressLine1: '100 Example Street',
      addressLine2: null,
      city: 'Sampletown',
      region: 'NY',
      postalCode: '10001',
      latitude: { toString: () => '40.750600' },
      longitude: -73.9972,
    },
  },
};

const timesheet: NurseTimesheetSource = {
  id: 'ts-1',
  shiftId: 's-1',
  status: 'EXCEPTION',
  clinicalMinutes: 700,
  nonClinicalMinutes: 0,
  surchargeTags: ['HOLIDAY'],
  varianceMinutes: -20,
  submittedAt: t('2027-03-10T16:00:00Z'),
  lockedAt: null,
  approvals: [
    {
      step: 'CLINICAL_EXEC',
      decision: 'RETURNED',
      at: t('2027-03-11T09:00:00Z'),
      note: 'Please correct clock-out time',
    },
  ],
};

const payout: NursePayoutSource = {
  id: 'p-1',
  periodStart: t('2027-03-08T00:00:00Z'),
  periodEnd: t('2027-03-14T00:00:00Z'),
  status: 'HELD',
  holdReasons: ['TAX_FORMS_INCOMPLETE'],
  totalCents: 66_000,
  paidAt: null,
  items: [{ timesheetId: 'ts-1', amountCents: 66_000 }],
  remittance: null,
};

const message: NurseChannelMessageSource = {
  id: 'm-1',
  body: 'Arrived, all good.',
  createdAt: t('2027-03-10T03:05:00Z'),
  clinicalWarning: false,
  authorStaff: null,
  authorNurse: { displayName: 'Bella' },
};

const SERIALIZERS = {
  profile: () => toNurseProfileDto(poison(profile)),
  credential: () => toNurseCredentialDto(poison(credential)),
  shiftSummary: () => toNurseShiftSummaryDto(poison(shift)),
  shiftDetail: () => toNurseShiftDetailDto(poison(shift)),
  timesheet: () => toNurseTimesheetDto(poison(timesheet)),
  payout: () => toNursePayoutDto(poison(payout)),
  channelMessage: () => toNurseChannelMessageDto(poison(message)),
};

/** The complete whitelist. Adding a field to a nurse response must update this list on purpose. */
const EXPECTED_KEYS: Record<keyof typeof SERIALIZERS, string[]> = {
  profile: [
    'id',
    'legalName',
    'displayName',
    'roleTier',
    'stage',
    'email',
    'pendingEmail',
    'phone',
    'emailConsent',
    'smsConsent',
    'zone',
    'languages',
    'specialties',
    'availability',
    'availability[].day',
    'availability[].from',
    'availability[].to',
    'taxFormsComplete',
    'hold',
    'hold.stage',
    'hold.reason',
  ],
  credential: [
    'type',
    'status',
    'issuedOn',
    'expiresOn',
    'rejectionReason',
    'renewalPending',
    'documents',
    'documents[].id',
    'documents[].filename',
    'documents[].mimeType',
    'documents[].sizeBytes',
    'documents[].uploadedAt',
  ],
  shiftSummary: [
    'id',
    'episodeId',
    'startsAt',
    'endsAt',
    'timeZone',
    'roleTier',
    'status',
    'assignmentStatus',
    'patient',
    'patient.label',
    'city',
  ],
  shiftDetail: [
    'id',
    'episodeId',
    'startsAt',
    'endsAt',
    'timeZone',
    'roleTier',
    'status',
    'assignmentStatus',
    'patient',
    'patient.label',
    'replacementRequired',
    'serviceAddress',
    'serviceAddress.line1',
    'serviceAddress.line2',
    'serviceAddress.city',
    'serviceAddress.region',
    'serviceAddress.postalCode',
    'serviceAddress.lat',
    'serviceAddress.lng',
    'operationalInstructions',
    'checklist',
    'checklist[].key',
    'checklist[].label',
    'checklist[].completed',
  ],
  timesheet: [
    'id',
    'shiftId',
    'status',
    'clinicalMinutes',
    'nonClinicalMinutes',
    'surchargeTags',
    'varianceMinutes',
    'submittedAt',
    'editable',
    'approvals',
    'approvals[].step',
    'approvals[].decision',
    'approvals[].at',
    'approvals[].note',
  ],
  payout: [
    'id',
    'periodStart',
    'periodEnd',
    'status',
    'totalCents',
    'paidAt',
    'holds',
    'holds[].reason',
    'holds[].message',
    'items',
    'items[].timesheetId',
    'items[].amountCents',
    'remittanceAvailable',
  ],
  channelMessage: [
    'id',
    'body',
    'createdAt',
    'clinicalWarning',
    'author',
    'author.kind',
    'author.name',
  ],
};

describe('nurse DTOs never expose clinical or extra fields (privacy boundary #3)', () => {
  for (const [name, serialize] of Object.entries(SERIALIZERS)) {
    describe(name, () => {
      const output = serialize();

      it('contains no value from a clinical or sensitive input field', () => {
        expect(JSON.stringify(output)).not.toContain(POISON);
      });

      it('has no key named after clinical content', () => {
        const hits = keyPaths(output).flatMap((path) =>
          path
            .split(/[.[\]]+/)
            .filter(Boolean)
            .flatMap((k) => clinicalKeywordsInIdentifier(k, CLINICAL_KEYWORDS)),
        );
        expect(hits).toEqual([]);
      });

      it('exposes exactly the whitelisted fields', () => {
        expect(keyPaths(output).sort()).toEqual(
          [...EXPECTED_KEYS[name as keyof typeof SERIALIZERS]].sort(),
        );
      });
    });
  }

  it('the self-check catches a leaking serializer', () => {
    const leaky = { ...toNurseProfileDto(profile), diagnosis: POISON };
    expect(JSON.stringify(leaky)).toContain(POISON);
    expect(keyPaths(leaky).flatMap((k) => clinicalKeywordsInIdentifier(k))).toEqual(['diagnosis']);
  });
});

describe('nurse DTO content', () => {
  it('N-3.3 patient shows display name, falling back to working ID', () => {
    expect(toNurseShiftDetailDto(shift).patient).toEqual({ label: 'Margaret' });
    const noName = {
      ...shift,
      episode: { ...shift.episode, member: { displayName: null, workingId: 'MBR-0001' } },
    };
    expect(toNurseShiftSummaryDto(noName).patient).toEqual({ label: 'MBR-0001' });
  });

  it('N-3.2 shift detail has address, instructions, checklist status and handover requirement', () => {
    const d = toNurseShiftDetailDto(shift);
    expect(d.serviceAddress).toMatchObject({
      line1: '100 Example Street',
      lat: 40.7506,
      lng: -73.9972,
    });
    expect(d.operationalInstructions).toBe('Use side entrance.');
    expect(d.checklist).toEqual([
      { key: 'arrival-check', label: 'Arrived', completed: true },
      { key: 'handover', label: 'Handover', completed: false },
    ]);
    expect(d.replacementRequired).toBe(true);
  });

  it('N-2.4 hold banner data for Bench Hold / Inactive only', () => {
    expect(toNurseProfileDto(profile).hold).toEqual({
      stage: 'BENCH_HOLD',
      reason: 'CPR certification expired',
    });
    expect(toNurseProfileDto({ ...profile, stage: 'BENCH_APPROVED' }).hold).toBeNull();
  });

  it('N-1.3 availability keeps only well-formed windows', () => {
    expect(toNurseProfileDto(profile).availability).toEqual([
      { day: 1, from: '08:00', to: '20:00' },
    ]);
  });

  it('N-2.2 document storage keys are never exposed', () => {
    expect(JSON.stringify(toNurseCredentialDto(credential))).not.toMatch(/storage/i);
    expect(toNurseCredentialDto(credential).expiresOn).toBe('2028-01-01');
  });

  it('N-5.4 / N-6.2 timesheet editability and payout hold messages', () => {
    expect(toNurseTimesheetDto(timesheet).editable).toBe(true);
    expect(toNursePayoutDto(payout).holds).toEqual([
      { reason: 'TAX_FORMS_INCOMPLETE', message: expect.stringMatching(/tax forms/i) },
    ]);
  });
});
