/**
 * Domain copies of the database enums. The domain package must not depend on
 * the database package, so the values are listed here; a test in packages/db
 * (`domain-enums.test.ts`) fails if these ever drift from schema.prisma.
 */

export const ROLE_KEYS = [
  'CLINICAL_EXEC',
  'OPS_EXEC',
  'CARE_COORDINATOR',
  'MEDICAL_ASSISTANT',
  'BILLING',
  'AUDITOR',
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const EPISODE_STAGES = [
  'INTAKE',
  'DISCOVERY',
  'QUOTED',
  'CONTRACTED',
  'ACTIVE',
  'PAUSED',
  'CLOSED',
] as const;
export type EpisodeStage = (typeof EPISODE_STAGES)[number];

export const NURSE_ROLE_TIERS = ['RN', 'LPN', 'CNA'] as const;
export type NurseRoleTier = (typeof NURSE_ROLE_TIERS)[number];

export const NURSE_STAGES = [
  'APPLIED',
  'CREDENTIALING',
  'CONTRACT_SENT',
  'BENCH_APPROVED',
  'BENCH_HOLD',
  'INACTIVE',
] as const;
export type NurseStage = (typeof NURSE_STAGES)[number];

export const CREDENTIAL_TYPES = ['LICENCE', 'CPR', 'TB', 'BACKGROUND'] as const;
export type CredentialType = (typeof CREDENTIAL_TYPES)[number];

export const CREDENTIAL_STATUSES = [
  'MISSING',
  'SUBMITTED',
  'VERIFIED',
  'EXPIRING',
  'EXPIRED',
  'REJECTED',
] as const;
export type CredentialStatus = (typeof CREDENTIAL_STATUSES)[number];

export const ENVELOPE_STATUSES = [
  'NOT_SENT',
  'SENT',
  'VIEWED',
  'SIGNED',
  'DECLINED',
  'VOIDED',
] as const;
export type EnvelopeStatus = (typeof ENVELOPE_STATUSES)[number];

export const SHIFT_STATUSES = ['SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const ASSIGNMENT_STATUSES = ['ASSIGNED', 'RELEASED', 'COMPLETED'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const CLOCK_EVENT_KINDS = ['IN', 'OUT'] as const;
export type ClockEventKind = (typeof CLOCK_EVENT_KINDS)[number];

export const GEO_EXCEPTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type GeoExceptionStatus = (typeof GEO_EXCEPTION_STATUSES)[number];

export const HOURS_TYPES = ['CLINICAL', 'NON_CLINICAL'] as const;
export type HoursType = (typeof HOURS_TYPES)[number];

export const TIMESHEET_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'IN_REVIEW',
  'APPROVED',
  'EXCEPTION',
  'HELD_FOR_DOCUMENTATION',
] as const;
export type TimesheetStatus = (typeof TIMESHEET_STATUSES)[number];

export const APPROVAL_STEPS = ['CLINICAL_EXEC', 'OPS_EXEC', 'CC_FINAL'] as const;
export type ApprovalStep = (typeof APPROVAL_STEPS)[number];

export const APPROVAL_DECISIONS = ['APPROVED', 'REJECTED', 'RETURNED'] as const;
export type ApprovalDecision = (typeof APPROVAL_DECISIONS)[number];

export const PAYOUT_STATUSES = ['PENDING', 'HELD', 'READY', 'PAID', 'FAILED'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const PAYOUT_HOLD_REASONS = [
  'HOURS_NOT_APPROVED',
  'DOCUMENTATION_INCOMPLETE',
  'TAX_FORMS_INCOMPLETE',
] as const;
export type PayoutHoldReason = (typeof PAYOUT_HOLD_REASONS)[number];

export const TASK_TYPES = [
  'HANDOFF',
  'CREDENTIAL_IMPACT',
  'GEO_EXCEPTION',
  'TIMESHEET_EXCEPTION',
  'RESTAFFING',
  'CALLBACK',
  'OTHER',
] as const;
export type TaskType = (typeof TASK_TYPES)[number];

/** Why a nurse is on Bench Hold (decides how the hold can be lifted). */
export const BENCH_HOLD_SOURCES = ['CREDENTIAL_EXPIRY', 'EXECUTIVE'] as const;
export type BenchHoldSource = (typeof BENCH_HOLD_SOURCES)[number];

/** Why a timesheet is in Exception (variance can be accepted; a return must be fixed). */
export const TIMESHEET_EXCEPTION_REASONS = ['VARIANCE', 'RETURNED'] as const;
export type TimesheetExceptionReason = (typeof TIMESHEET_EXCEPTION_REASONS)[number];

/** Config change requests (dual approval for money-affecting changes). */
export const CONFIG_CHANGE_STATUSES = [
  'PROPOSED',
  'APPROVED',
  'REJECTED',
  'APPLIED',
  'WITHDRAWN',
] as const;
export type ConfigChangeStatus = (typeof CONFIG_CHANGE_STATUSES)[number];

/** Schema enum name -> domain list, used by the drift test in packages/db. */
export const DOMAIN_ENUMS: Readonly<Record<string, readonly string[]>> = {
  RoleKey: ROLE_KEYS,
  EpisodeStage: EPISODE_STAGES,
  NurseRoleTier: NURSE_ROLE_TIERS,
  NurseStage: NURSE_STAGES,
  CredentialType: CREDENTIAL_TYPES,
  CredentialStatus: CREDENTIAL_STATUSES,
  EnvelopeStatus: ENVELOPE_STATUSES,
  ShiftStatus: SHIFT_STATUSES,
  AssignmentStatus: ASSIGNMENT_STATUSES,
  ClockEventKind: CLOCK_EVENT_KINDS,
  GeoExceptionStatus: GEO_EXCEPTION_STATUSES,
  HoursType: HOURS_TYPES,
  TimesheetStatus: TIMESHEET_STATUSES,
  ApprovalStep: APPROVAL_STEPS,
  ApprovalDecision: APPROVAL_DECISIONS,
  PayoutStatus: PAYOUT_STATUSES,
  PayoutHoldReason: PAYOUT_HOLD_REASONS,
  TaskType: TASK_TYPES,
  BenchHoldSource: BENCH_HOLD_SOURCES,
  TimesheetExceptionReason: TIMESHEET_EXCEPTION_REASONS,
  ConfigChangeStatus: CONFIG_CHANGE_STATUSES,
};
