/**
 * Nurse portal read models (master plan, "Privacy and compliance boundaries" #3):
 * minimum-necessary DTOs for the nurse API (/api/nurse/*).
 *
 * Serializers WHITELIST fields: every output property is assigned explicitly
 * from a named input property. Nothing is spread, copied or passed through, so
 * extra properties on the input (from a wider database row) can never leak.
 * The patient view is display name or working ID, service address and
 * operational instructions only: no clinical data, no family, no money.
 */
import type {
  ApprovalDecision,
  ApprovalStep,
  AssignmentStatus,
  CredentialStatus,
  CredentialType,
  NurseRoleTier,
  NurseStage,
  PayoutHoldReason,
  PayoutStatus,
  ShiftStatus,
  TimesheetStatus,
} from '../enums.ts';
import { PAYOUT_HOLD_MESSAGES } from '../rules/payouts.ts';
import { canNurseEditTimesheet } from '../rules/timesheets.ts';

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);
/** @db.Date values arrive as UTC-midnight Dates; expose them as YYYY-MM-DD. */
const dateOnly = (d: Date | null | undefined): string | null =>
  d ? d.toISOString().slice(0, 10) : null;

// ---------------------------------------------------------------------------
// Profile (N-1.2 to N-1.4, N-2.4)
// ---------------------------------------------------------------------------

export interface NurseProfileSource {
  readonly id: string;
  readonly legalName: string;
  readonly displayName: string;
  readonly roleTier: NurseRoleTier;
  readonly stage: NurseStage;
  readonly languages: readonly string[];
  readonly specialties: readonly string[];
  readonly availability: unknown;
  readonly taxFormsComplete: boolean;
  readonly benchHoldReason: string | null;
  readonly zone: { readonly name: string } | null;
  readonly portalAccount: {
    readonly email: string;
    readonly phone: string | null;
    readonly pendingEmail: string | null;
    readonly emailConsent: boolean;
    readonly smsConsent: boolean;
  };
}

export interface NurseProfileDto {
  readonly id: string;
  readonly legalName: string;
  readonly displayName: string;
  readonly roleTier: NurseRoleTier;
  readonly stage: NurseStage;
  readonly email: string;
  /** N-1.3: a new email address awaiting verification. */
  readonly pendingEmail: string | null;
  readonly phone: string | null;
  /** Privacy boundary #7: alerts go by email / SMS only with consent. */
  readonly emailConsent: boolean;
  readonly smsConsent: boolean;
  readonly zone: string | null;
  readonly languages: string[];
  readonly specialties: string[];
  readonly availability: AvailabilityWindowDto[];
  readonly taxFormsComplete: boolean;
  /** N-2.4: present when new assignments are blocked. */
  readonly hold: {
    readonly stage: 'BENCH_HOLD' | 'INACTIVE';
    readonly reason: string | null;
  } | null;
}

export interface AvailabilityWindowDto {
  readonly day: number;
  readonly from: string;
  readonly to: string;
}

/** Availability is JSON in the database; keep only well-formed windows, field by field. */
function availabilityDto(value: unknown): AvailabilityWindowDto[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((w: unknown) => {
    if (typeof w !== 'object' || w === null) return [];
    const { day, from, to } = w as Record<string, unknown>;
    return Number.isInteger(day) && typeof from === 'string' && typeof to === 'string'
      ? [{ day: day as number, from, to }]
      : [];
  });
}

export function toNurseProfileDto(src: NurseProfileSource): NurseProfileDto {
  return {
    id: src.id,
    legalName: src.legalName,
    displayName: src.displayName,
    roleTier: src.roleTier,
    stage: src.stage,
    email: src.portalAccount.email,
    pendingEmail: src.portalAccount.pendingEmail,
    phone: src.portalAccount.phone,
    emailConsent: src.portalAccount.emailConsent,
    smsConsent: src.portalAccount.smsConsent,
    zone: src.zone ? src.zone.name : null,
    languages: [...src.languages],
    specialties: [...src.specialties],
    availability: availabilityDto(src.availability),
    taxFormsComplete: src.taxFormsComplete,
    hold:
      src.stage === 'BENCH_HOLD' || src.stage === 'INACTIVE'
        ? { stage: src.stage, reason: src.benchHoldReason }
        : null,
  };
}

// ---------------------------------------------------------------------------
// Credentials (N-2.1, N-2.2)
// ---------------------------------------------------------------------------

export interface NurseCredentialSource {
  readonly type: CredentialType;
  readonly status: CredentialStatus;
  /** A newer document awaits staff review while the current one stays valid. */
  readonly renewalPending: boolean;
  readonly issuedOn: Date | null;
  readonly expiresOn: Date | null;
  readonly rejectionReason: string | null;
  readonly documents: readonly {
    readonly id: string;
    readonly originalFilename: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly uploadedAt: Date;
  }[];
}

export interface NurseCredentialDto {
  readonly type: CredentialType;
  readonly status: CredentialStatus;
  readonly renewalPending: boolean;
  readonly issuedOn: string | null;
  readonly expiresOn: string | null;
  readonly rejectionReason: string | null;
  /** Storage keys are never exposed; downloads go through short-lived signed URLs. */
  readonly documents: {
    readonly id: string;
    readonly filename: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly uploadedAt: string;
  }[];
}

export function toNurseCredentialDto(src: NurseCredentialSource): NurseCredentialDto {
  return {
    type: src.type,
    status: src.status,
    renewalPending: src.renewalPending,
    issuedOn: dateOnly(src.issuedOn),
    expiresOn: dateOnly(src.expiresOn),
    rejectionReason: src.rejectionReason,
    documents: src.documents.map((d) => ({
      id: d.id,
      filename: d.originalFilename,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      uploadedAt: d.uploadedAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Shifts and the operational patient view (N-3.1 to N-3.3)
// ---------------------------------------------------------------------------

export interface NurseShiftSource {
  readonly id: string;
  readonly startsAt: Date;
  readonly endsAt: Date;
  readonly roleTier: NurseRoleTier;
  readonly status: ShiftStatus;
  readonly replacementRequired: boolean;
  readonly assignmentStatus: AssignmentStatus;
  readonly checklistItems: readonly { readonly key: string; readonly label: string }[];
  readonly completedItemKeys: readonly string[];
  readonly episode: {
    readonly id: string;
    readonly timeZone: string;
    readonly operationalInstructions: string | null;
    readonly member: { readonly displayName: string | null; readonly workingId: string };
    readonly household: {
      readonly addressLine1: string;
      readonly addressLine2: string | null;
      readonly city: string;
      readonly region: string;
      readonly postalCode: string;
      readonly latitude: number | { toString(): string };
      readonly longitude: number | { toString(): string };
    };
  };
}

export interface NursePatientDto {
  /** Display name, or the working ID when no display name is set. */
  readonly label: string;
}

export interface NurseServiceAddressDto {
  readonly line1: string;
  readonly line2: string | null;
  readonly city: string;
  readonly region: string;
  readonly postalCode: string;
  readonly lat: number;
  readonly lng: number;
}

export interface NurseShiftSummaryDto {
  readonly id: string;
  readonly episodeId: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timeZone: string;
  readonly roleTier: NurseRoleTier;
  readonly status: ShiftStatus;
  readonly assignmentStatus: AssignmentStatus;
  readonly patient: NursePatientDto;
  readonly city: string;
}

export interface NurseShiftDetailDto extends Omit<NurseShiftSummaryDto, 'city'> {
  readonly replacementRequired: boolean;
  readonly serviceAddress: NurseServiceAddressDto;
  readonly operationalInstructions: string | null;
  readonly checklist: {
    readonly key: string;
    readonly label: string;
    readonly completed: boolean;
  }[];
}

const patientDto = (m: NurseShiftSource['episode']['member']): NursePatientDto => ({
  label: m.displayName && m.displayName.trim() !== '' ? m.displayName : m.workingId,
});

export function toNurseShiftSummaryDto(src: NurseShiftSource): NurseShiftSummaryDto {
  return {
    id: src.id,
    episodeId: src.episode.id,
    startsAt: src.startsAt.toISOString(),
    endsAt: src.endsAt.toISOString(),
    timeZone: src.episode.timeZone,
    roleTier: src.roleTier,
    status: src.status,
    assignmentStatus: src.assignmentStatus,
    patient: patientDto(src.episode.member),
    city: src.episode.household.city,
  };
}

export function toNurseShiftDetailDto(src: NurseShiftSource): NurseShiftDetailDto {
  const h = src.episode.household;
  const done = new Set(src.completedItemKeys);
  return {
    id: src.id,
    episodeId: src.episode.id,
    startsAt: src.startsAt.toISOString(),
    endsAt: src.endsAt.toISOString(),
    timeZone: src.episode.timeZone,
    roleTier: src.roleTier,
    status: src.status,
    assignmentStatus: src.assignmentStatus,
    patient: patientDto(src.episode.member),
    replacementRequired: src.replacementRequired,
    serviceAddress: {
      line1: h.addressLine1,
      line2: h.addressLine2,
      city: h.city,
      region: h.region,
      postalCode: h.postalCode,
      lat: Number(h.latitude.toString()),
      lng: Number(h.longitude.toString()),
    },
    operationalInstructions: src.episode.operationalInstructions,
    checklist: src.checklistItems.map((i) => ({
      key: i.key,
      label: i.label,
      completed: done.has(i.key),
    })),
  };
}

// ---------------------------------------------------------------------------
// Timesheets (N-5.2, N-5.3)
// ---------------------------------------------------------------------------

export interface NurseTimesheetSource {
  readonly id: string;
  readonly shiftId: string;
  readonly status: TimesheetStatus;
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
  readonly surchargeTags: readonly string[];
  readonly varianceMinutes: number;
  readonly submittedAt: Date | null;
  readonly lockedAt: Date | null;
  readonly approvals: readonly {
    readonly step: ApprovalStep;
    readonly decision: ApprovalDecision;
    readonly at: Date;
    readonly note: string | null;
  }[];
}

export interface NurseTimesheetDto {
  readonly id: string;
  readonly shiftId: string;
  readonly status: TimesheetStatus;
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
  readonly surchargeTags: string[];
  readonly varianceMinutes: number;
  readonly submittedAt: string | null;
  /** N-5.4. */
  readonly editable: boolean;
  /** Approval steps and outcomes; approver identities are not shown. */
  readonly approvals: {
    readonly step: ApprovalStep;
    readonly decision: ApprovalDecision;
    readonly at: string;
    readonly note: string | null;
  }[];
}

export function toNurseTimesheetDto(src: NurseTimesheetSource): NurseTimesheetDto {
  return {
    id: src.id,
    shiftId: src.shiftId,
    status: src.status,
    clinicalMinutes: src.clinicalMinutes,
    nonClinicalMinutes: src.nonClinicalMinutes,
    surchargeTags: [...src.surchargeTags],
    varianceMinutes: src.varianceMinutes,
    submittedAt: iso(src.submittedAt),
    editable: canNurseEditTimesheet({ status: src.status, lockedAt: src.lockedAt }),
    approvals: src.approvals.map((a) => ({
      step: a.step,
      decision: a.decision,
      at: a.at.toISOString(),
      note: a.note,
    })),
  };
}

// ---------------------------------------------------------------------------
// Payouts (N-6.1 to N-6.3)
// ---------------------------------------------------------------------------

export interface NursePayoutSource {
  readonly id: string;
  readonly periodStart: Date;
  readonly periodEnd: Date;
  readonly status: PayoutStatus;
  readonly holdReasons: readonly PayoutHoldReason[];
  readonly totalCents: number;
  readonly paidAt: Date | null;
  readonly items: readonly { readonly timesheetId: string; readonly amountCents: number }[];
  readonly remittance: { readonly generatedAt: Date } | null;
}

export interface NursePayoutDto {
  readonly id: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly status: PayoutStatus;
  readonly totalCents: number;
  readonly paidAt: string | null;
  /** N-6.2: stored reasons with plain-language explanations. */
  readonly holds: { readonly reason: PayoutHoldReason; readonly message: string }[];
  readonly items: { readonly timesheetId: string; readonly amountCents: number }[];
  readonly remittanceAvailable: boolean;
}

export function toNursePayoutDto(src: NursePayoutSource): NursePayoutDto {
  return {
    id: src.id,
    periodStart: dateOnly(src.periodStart) as string,
    periodEnd: dateOnly(src.periodEnd) as string,
    status: src.status,
    totalCents: src.totalCents,
    paidAt: iso(src.paidAt),
    holds: src.holdReasons.map((reason) => ({ reason, message: PAYOUT_HOLD_MESSAGES[reason] })),
    items: src.items.map((i) => ({ timesheetId: i.timesheetId, amountCents: i.amountCents })),
    remittanceAvailable: src.remittance !== null,
  };
}

// ---------------------------------------------------------------------------
// Episode channel (N-3.4, N-3.5)
// ---------------------------------------------------------------------------

export interface NurseChannelMessageSource {
  readonly id: string;
  readonly body: string;
  readonly createdAt: Date;
  readonly clinicalWarning: boolean;
  readonly authorStaff: { readonly firstName: string } | null;
  readonly authorNurse: { readonly displayName: string } | null;
}

export interface NurseChannelMessageDto {
  readonly id: string;
  readonly body: string;
  readonly createdAt: string;
  readonly clinicalWarning: boolean;
  readonly author: { readonly kind: 'staff' | 'nurse'; readonly name: string } | null;
}

export function toNurseChannelMessageDto(src: NurseChannelMessageSource): NurseChannelMessageDto {
  const author = src.authorStaff
    ? { kind: 'staff' as const, name: src.authorStaff.firstName }
    : src.authorNurse
      ? { kind: 'nurse' as const, name: src.authorNurse.displayName }
      : null;
  return {
    id: src.id,
    body: src.body,
    createdAt: src.createdAt.toISOString(),
    clinicalWarning: src.clinicalWarning,
    author,
  };
}
