/**
 * Row types for the Phase 1 aggregates. They mirror the Prisma models in
 * packages/db/prisma/schema.prisma field for field (Decimal columns become
 * numbers; @db.Date columns are UTC-midnight Dates, as Prisma returns them),
 * so the Prisma repositories (Stage 6) map rows one to one.
 *
 * PRIVACY: there is no clinical field anywhere in this file; the schema
 * privacy test in packages/db and records.test.ts enforce it.
 */
import type { COMPLEXITY_BANDS } from '@carebridge/domain';
import type {
  ApprovalDecision,
  ApprovalStep,
  AssignmentStatus,
  BenchHoldSource,
  ClockEventKind,
  CredentialStatus,
  CredentialType,
  EnvelopeStatus,
  EpisodeStage,
  GeoExceptionStatus,
  NurseRoleTier,
  NurseStage,
  PayoutHoldReason,
  PayoutStatus,
  RoleKey,
  ShiftStatus,
  SurchargeTag,
  TaskType,
  TimesheetExceptionReason,
  TimesheetStatus,
} from '@carebridge/domain';

export type AccountStatus = 'INVITED' | 'ACTIVE' | 'DISABLED';
export type TaskStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'CANCELLED';
export type AuditActorType = 'STAFF' | 'PORTAL_ACCOUNT' | 'SYSTEM';

interface Timestamps {
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

// --- Identity ---------------------------------------------------------------

export interface StaffUserRow extends Timestamps {
  readonly id: string;
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly status: AccountStatus;
  readonly roles: readonly RoleKey[];
  readonly reconciliationDelegatedUntil?: Date | null;
  readonly passwordHash: string | null;
  /** AES-256-GCM encrypted TOTP secret (never stored in clear). */
  readonly mfaSecretEnc: string | null;
  readonly mfaEnabledAt: Date | null;
  /** Last accepted TOTP time step, so a code can never be replayed. */
  readonly mfaLastStep: number | null;
  readonly failedLoginCount: number;
  readonly lockedUntil: Date | null;
  readonly lastLoginAt: Date | null;
  readonly deletedAt: Date | null;
}

export interface PortalAccountRow extends Timestamps {
  readonly id: string;
  readonly type: 'NURSE' | 'FAMILY' | 'PARTNER';
  readonly googleSubject?: string | null;
  readonly email: string;
  readonly emailVerifiedAt: Date | null;
  /** N-1.3: a new email waits here until verified. */
  readonly pendingEmail: string | null;
  readonly phone: string | null;
  readonly status: AccountStatus;
  readonly passwordHash: string | null;
  readonly mfaSecretEnc: string | null;
  readonly mfaEnabledAt: Date | null;
  readonly mfaLastStep: number | null;
  readonly failedLoginCount: number;
  readonly lockedUntil: Date | null;
  readonly lastLoginAt: Date | null;
  /** Privacy boundary #7: email / SMS only when consent is recorded. */
  readonly emailConsent: boolean;
  readonly emailConsentAt: Date | null;
  readonly smsConsent: boolean;
  readonly smsConsentAt: Date | null;
  readonly deletedAt: Date | null;
}

/** Staff and portal sessions live in separate tables (separate login models). */
export interface SessionRow {
  readonly id: string;
  /** SHA-256 of the cookie token; the token itself is never stored. */
  readonly tokenHash: string;
  readonly accountId: string;
  readonly mfaVerifiedAt: Date | null;
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
}

/**
 * Nurse portal only (owner decision 2026-11-28): a device on which MFA is
 * remembered for `auth.trustedDeviceDays`. The password is still required;
 * only the code step is skipped. Revocable by the nurse; all of an account's
 * devices are revoked when its password changes.
 */
export interface TrustedDeviceRow {
  readonly id: string;
  readonly accountId: string;
  /** SHA-256 of the device cookie token; the token itself is never stored. */
  readonly tokenHash: string;
  /** Browser description shown to the nurse (user agent, truncated). */
  readonly label: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
}

export interface EmailVerificationRow {
  readonly id: string;
  readonly portalAccountId: string;
  readonly email: string;
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
  readonly createdAt: Date;
}

// --- Households and episodes (read only in Phase 1) --------------------------

export interface HouseholdRow extends Timestamps {
  readonly deletedAt?: Date | null;
  readonly id: string;
  readonly name: string;
  readonly addressLine1: string;
  readonly addressLine2: string | null;
  readonly city: string;
  readonly region: string;
  readonly postalCode: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly timeZone: string;
}

export interface MemberRow extends Timestamps {
  readonly deletedAt?: Date | null;
  readonly id: string;
  readonly householdId: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly displayName: string;
  readonly maskedName: string;
  readonly workingId: string;
}

export interface EpisodeRow extends Timestamps {
  readonly deletedAt?: Date | null;
  readonly id: string;
  readonly episodeCode: string;
  readonly householdId: string;
  readonly memberId: string;
  readonly stage: EpisodeStage;
  readonly coordinatorId: string | null;
  readonly stageChangedAt?: Date;
  readonly complexityBand?: (typeof COMPLEXITY_BANDS)[number] | null;
  readonly questionnaireCompleted?: boolean;
  readonly questionnaireCompletedAt?: Date | null;
  readonly timeZone: string;
  readonly operationalInstructions: string | null;
  readonly carePlanCreated: boolean;
  readonly carePlanCreatedAt?: Date | null;
  readonly legalHold: boolean;
}

export interface EpisodeChannelRow {
  readonly id: string;
  readonly episodeId: string;
  readonly createdAt: Date;
}

export interface ChannelMessageRow {
  readonly id: string;
  readonly channelId: string;
  readonly authorStaffId: string | null;
  readonly authorPortalAccountId: string | null;
  readonly body: string;
  readonly audience: 'TEAM' | 'FAMILY';
  readonly clinicalWarning: boolean;
  readonly clinicalWarningTerms: readonly string[];
  readonly createdAt: Date;
}

// --- Workforce ----------------------------------------------------------------

export interface ZoneRow {
  readonly id: string;
  readonly name: string;
}

export interface NurseProfileRow extends Timestamps {
  readonly id: string;
  readonly portalAccountId: string;
  readonly legalName: string;
  readonly displayName: string;
  readonly roleTier: NurseRoleTier;
  readonly stage: NurseStage;
  readonly stageChangedAt: Date;
  readonly zoneId: string | null;
  readonly languages: readonly string[];
  readonly specialties: readonly string[];
  readonly availability: unknown;
  readonly hourlyRateCents: number | null;
  readonly taxFormsComplete: boolean;
  readonly taxFormsCompletedAt: Date | null;
  readonly benchHoldReason: string | null;
  readonly benchHoldSource: BenchHoldSource | null;
  readonly benchHoldStartedAt: Date | null;
  readonly benchHoldLiftReason: string | null;
  readonly benchHoldLiftRequires: readonly CredentialType[];
  readonly reactivatedAt: Date | null;
  readonly deletedAt: Date | null;
}

export interface CredentialRow extends Timestamps {
  readonly id: string;
  readonly nurseId: string;
  readonly type: CredentialType;
  readonly status: CredentialStatus;
  readonly issuedOn: Date | null;
  readonly expiresOn: Date | null;
  readonly verifiedById: string | null;
  readonly verifiedAt: Date | null;
  readonly rejectionReason: string | null;
}

export interface CredentialDocumentRow {
  readonly id: string;
  readonly credentialId: string;
  readonly storageKey: string;
  readonly originalFilename: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  /** Dates printed on this document; applied to the credential when verified. */
  readonly issuedOn: Date;
  readonly expiresOn: Date;
  readonly uploadedAt: Date;
  /** Set when staff verified or rejected this document. */
  readonly reviewedAt: Date | null;
}

export interface CredentialAlertRow {
  readonly id: string;
  readonly credentialId: string;
  readonly threshold: number;
  readonly expiresOn: Date;
  readonly sentAt: Date;
}

export interface TaxFormDocumentRow {
  readonly id: string;
  readonly nurseId: string;
  readonly storageKey: string;
  readonly originalFilename: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadedAt: Date;
  readonly verifiedById: string | null;
  readonly verifiedAt: Date | null;
  readonly rejectionReason: string | null;
}

export type AgreementKind = 'CONTRACTOR' | 'PRIVACY';

/** ContractorAgreement and PrivacyAcknowledgement share this shape. */
export interface NurseAgreementRow extends Timestamps {
  readonly id: string;
  readonly kind: AgreementKind;
  readonly nurseId: string;
  readonly envelopeId: string | null;
  readonly status: EnvelopeStatus;
  readonly documentVersion: string;
  readonly sentAt: Date | null;
  readonly signedAt: Date | null;
}

// --- Scheduling -------------------------------------------------------------------

export interface ChecklistTemplateRow {
  readonly id: string;
  readonly name: string;
  readonly version: number;
  readonly items: readonly { readonly key: string; readonly label: string }[];
}

export interface ShiftRow extends Timestamps {
  readonly id: string;
  readonly episodeId: string;
  readonly roleTier: NurseRoleTier;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly checklistTemplateId: string | null;
  readonly replacementRequired: boolean;
  readonly status: ShiftStatus;
  readonly documentationComplete: boolean;
  readonly documentationCompleteAt: Date | null;
  readonly deletedAt: Date | null;
}

export interface ShiftAssignmentRow extends Timestamps {
  readonly id: string;
  readonly shiftId: string;
  readonly nurseId: string;
  readonly assignedById: string;
  readonly status: AssignmentStatus;
  readonly assignedAt: Date;
  readonly releasedAt: Date | null;
  readonly releaseReason: string | null;
  /** Set when a Care Coordinator assigned a higher-tier nurse than the shift needs. */
  readonly tierOverrideReason: string | null;
}

export interface ClockEventRow {
  readonly id: string;
  readonly shiftId: string;
  readonly nurseId: string;
  readonly kind: ClockEventKind;
  readonly at: Date;
  readonly lat: number;
  readonly lng: number;
  readonly accuracyM: number;
  readonly distanceM: number;
  readonly accepted: boolean;
  readonly geoExceptionId: string | null;
  readonly createdAt: Date;
}

export interface ClockEventDraft {
  readonly at: string;
  readonly lat: number;
  readonly lng: number;
  readonly accuracyM: number;
  readonly distanceM: number;
}

export interface GeoExceptionRow extends Timestamps {
  readonly id: string;
  readonly shiftId: string;
  readonly nurseId: string;
  readonly kind: ClockEventKind;
  readonly clockEventDraft: ClockEventDraft;
  readonly reason: string;
  readonly status: GeoExceptionStatus;
  readonly reviewedById: string | null;
  readonly reviewedAt: Date | null;
}

export interface ChecklistCompletionRow {
  readonly id: string;
  readonly shiftId: string;
  readonly itemKey: string;
  readonly completedByNurseId: string;
  readonly completedAt: Date;
}

// --- Timesheets and money out ---------------------------------------------------------

export interface TimesheetRow extends Timestamps {
  readonly id: string;
  readonly shiftId: string;
  readonly nurseId: string;
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
  readonly surchargeTags: readonly SurchargeTag[];
  readonly status: TimesheetStatus;
  readonly exceptionReason: TimesheetExceptionReason | null;
  readonly varianceMinutes: number;
  readonly submittedAt: Date | null;
  readonly lockedAt: Date | null;
}

export interface TimesheetApprovalRow {
  readonly id: string;
  readonly timesheetId: string;
  readonly step: ApprovalStep;
  readonly decision: ApprovalDecision;
  readonly byId: string;
  readonly at: Date;
  readonly note: string | null;
  readonly clearedAt: Date | null;
}

export interface PayoutRow extends Timestamps {
  readonly id: string;
  readonly nurseId: string;
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly status: PayoutStatus;
  readonly holdReasons: readonly PayoutHoldReason[];
  readonly totalCents: number;
  readonly railReference: string | null;
  readonly paidAt: Date | null;
}

export interface PayoutItemRow {
  readonly id: string;
  readonly payoutId: string;
  readonly timesheetId: string;
  readonly amountCents: number;
  readonly createdAt: Date;
}

export interface RemittanceRow {
  readonly id: string;
  readonly payoutId: string;
  readonly storageKey: string;
  readonly generatedAt: Date;
}

// --- Ops, audit, config -------------------------------------------------------------------

export interface TaskRow extends Timestamps {
  readonly id: string;
  readonly type: TaskType;
  readonly status: TaskStatus;
  readonly title: string;
  readonly description: string | null;
  readonly ownerId: string | null;
  readonly createdById: string | null;
  readonly dueAt: Date | null;
  readonly completedAt: Date | null;
  readonly episodeId: string | null;
  readonly nurseId: string | null;
  readonly shiftId: string | null;
  readonly timesheetId: string | null;
  readonly geoExceptionId: string | null;
}

export interface AuditLogRow {
  readonly id: string;
  readonly occurredAt: Date;
  readonly actorType: AuditActorType;
  readonly actorStaffId: string | null;
  readonly actorPortalAccountId: string | null;
  readonly action: string;
  readonly entityType: string;
  readonly entityId: string | null;
  readonly before: unknown;
  readonly after: unknown;
  readonly ipAddress: string | null;
  readonly userAgent: string | null;
  readonly requestId: string | null;
}

export interface SystemSettingRow {
  readonly key: string;
  readonly value: unknown;
  readonly description: string;
}

export interface GoLiveGateRow {
  readonly itemKey: string;
  readonly status: 'NOT_STARTED' | 'IN_PROGRESS' | 'GREEN';
}
