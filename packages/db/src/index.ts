// @carebridge/db: Prisma schema, migrations, seed and the database client.
//
// Hard rule: no table may ever have columns for clinical content (diagnoses,
// medications, vitals, allergies, labs, clinical notes, care-plan text).
// From the clinical record system we store only flags and timestamps.
// src/schema-privacy.test.ts enforces this on every test run.
export { createPrismaClient, withJobLock, type Db } from './client.ts';
export { allocateRecordId, type SqlRunner } from './record-ids.ts';
export { readSystemSettings, type SystemSettingReader } from './settings.ts';
export { Prisma } from './generated/prisma/client.ts';
export { goLiveGateItemKey } from './go-live-gate-keys.ts';
export type {
  Agreement,
  BusinessHoursCalendar,
  ChangeOrder,
  ConfigChangeRequest,
  ComplexityBandConfig,
  FamilyPayerContact,
  HolidayCalendar,
  Lead,
  Invoice,
  LedgerEntry,
  NteCap,
  NteIncreaseRequest,
  Payment,
  Quote,
  QuoteVersion,
  RateSheet,
  RateTable,
  RateVersion,
  Referral,
  ReferralPartner,
  PartnerContact,
  PartnerTier,
  PointsLedger,
  ReconciliationDraft,
  RetainerWallet,
  ZipAllowlist,
} from './generated/prisma/client.ts';
