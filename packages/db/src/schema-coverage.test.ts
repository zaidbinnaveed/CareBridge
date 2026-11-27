import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GO_LIVE_GATE_ITEMS } from '@carebridge/domain';
import { describe, expect, it } from 'vitest';
import { goLiveGateItemKey } from './go-live-gate-keys.ts';
import { listSchemaIdentifiers } from './schema-identifiers.ts';

// M1 requirement: a model for EVERY entity in the master plan's "Core domain
// model" table, plus the Phase 1 key-table fields.

const schema = readFileSync(
  fileURLToPath(new URL('../prisma/schema.prisma', import.meta.url)),
  'utf8',
);
const ids = listSchemaIdentifiers(schema);
const models = new Set(ids.filter((i) => i.kind === 'model').map((i) => i.name));
const fieldsOf = (model: string) =>
  ids.filter((i) => i.kind === 'field' && i.parent === model).map((i) => i.name);

const PLAN_ENTITIES = [
  'StaffUser',
  'Role',
  'PortalAccount',
  'Household',
  'Member',
  'FamilyPayerContact',
  'Lead',
  'Referral',
  'Episode',
  'RateTable',
  'RateVersion',
  'Quote',
  'QuoteVersion',
  'RateSheet',
  'Agreement',
  'ChangeOrder',
  'RetainerWallet',
  'LedgerEntry',
  'Payment',
  'Invoice',
  'NteCap',
  'ReconciliationDraft',
  'NurseProfile',
  'Credential',
  'CredentialDocument',
  'CredentialAlert',
  'ContractorAgreement',
  'PrivacyAcknowledgement',
  'Shift',
  'ShiftAssignment',
  'ClockEvent',
  'ChecklistCompletion',
  'GeoException',
  'Timesheet',
  'TimesheetApproval',
  'Payout',
  'PayoutItem',
  'Remittance',
  'EpisodeChannel',
  'ChannelMessage',
  'Task',
  'ReferralPartner',
  'PartnerContact',
  'PointsLedger',
  'HolidayCalendar',
  'BusinessHoursCalendar',
  'ZipAllowlist',
  'ComplexityBandConfig',
  'GoLiveGate',
  'AuditLog',
];

// "Key Phase 1 tables" from the plan (fields beyond id, createdAt, updatedAt).
const PLAN_FIELDS: Record<string, string[]> = {
  NurseProfile: [
    'portalAccountId',
    'legalName',
    'displayName',
    'roleTier',
    'stage',
    'zoneId',
    'languages',
    'specialties',
    'availability',
    'taxFormsComplete',
    'benchHoldReason',
  ],
  Credential: [
    'nurseId',
    'type',
    'status',
    'issuedOn',
    'expiresOn',
    'verifiedById',
    'verifiedAt',
    'rejectionReason',
  ],
  CredentialDocument: ['credentialId', 'storageKey', 'mimeType', 'sizeBytes', 'uploadedAt'],
  CredentialAlert: ['credentialId', 'threshold', 'sentAt'],
  ContractorAgreement: ['nurseId', 'envelopeId', 'status', 'signedAt', 'documentVersion'],
  PrivacyAcknowledgement: ['nurseId', 'envelopeId', 'status', 'signedAt', 'documentVersion'],
  Shift: [
    'episodeId',
    'roleTier',
    'startsAt',
    'endsAt',
    'checklistTemplateId',
    'replacementRequired',
    'status',
  ],
  ShiftAssignment: ['shiftId', 'nurseId', 'assignedById', 'status'],
  ClockEvent: [
    'shiftId',
    'nurseId',
    'kind',
    'at',
    'lat',
    'lng',
    'accuracyM',
    'distanceM',
    'accepted',
    'geoExceptionId',
  ],
  GeoException: ['clockEventDraft', 'reason', 'status', 'reviewedById'],
  ChecklistCompletion: ['shiftId', 'itemKey', 'completedAt'],
  Timesheet: [
    'shiftId',
    'nurseId',
    'clinicalMinutes',
    'nonClinicalMinutes',
    'surchargeTags',
    'status',
    'varianceMinutes',
    'submittedAt',
  ],
  TimesheetApproval: ['timesheetId', 'step', 'decision', 'byId', 'at', 'note'],
  Payout: ['nurseId', 'periodStart', 'periodEnd', 'status', 'holdReasons', 'railReference'],
  PayoutItem: ['timesheetId', 'amountCents'],
  EpisodeChannel: ['episodeId'],
  ChannelMessage: ['channelId', 'body', 'clinicalWarning', 'createdAt'],
};

describe('schema covers the master plan', () => {
  it.each(PLAN_ENTITIES)('has a model for %s', (entity) => {
    expect(models.has(entity)).toBe(true);
  });

  it.each(Object.entries(PLAN_FIELDS))('%s has the plan fields', (model, fields) => {
    expect(fieldsOf(model)).toEqual(expect.arrayContaining(fields));
  });

  it('GoLiveGateItemKey enum matches the domain go-live gate items', () => {
    const enumValues = ids
      .filter((i) => i.kind === 'enumValue' && i.parent === 'GoLiveGateItemKey')
      .map((i) => i.name);
    expect(enumValues).toEqual(GO_LIVE_GATE_ITEMS.map(goLiveGateItemKey));
  });

  it('stores money as integer cents', () => {
    const moneyFields = ids.filter((i) => i.kind === 'field' && /Cents$/.test(i.name));
    expect(moneyFields.length).toBeGreaterThan(5);
    for (const f of moneyFields) {
      const line = schema.split(/\r?\n/)[f.line - 1] ?? '';
      expect(line, `${f.parent}.${f.name}`).toMatch(/\bInt\b/);
    }
  });
});
