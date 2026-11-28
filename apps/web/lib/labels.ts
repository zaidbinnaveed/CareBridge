/** Plain-language labels and tones for statuses shown on screens. */
import type { Tone } from '@carebridge/ui';

type Label = { readonly label: string; readonly tone: Tone };

export const NURSE_STAGE: Record<string, Label> = {
  APPLIED: { label: 'Applied', tone: 'neutral' },
  CREDENTIALING: { label: 'Credentialing', tone: 'info' },
  CONTRACT_SENT: { label: 'Contract sent', tone: 'info' },
  BENCH_APPROVED: { label: 'Bench approved', tone: 'success' },
  BENCH_HOLD: { label: 'Bench hold', tone: 'warning' },
  INACTIVE: { label: 'Inactive', tone: 'danger' },
};

export const CREDENTIAL_TYPE: Record<string, string> = {
  LICENCE: 'Nursing licence',
  CPR: 'CPR certification',
  TB: 'TB test',
  BACKGROUND: 'Background check',
};

export const CREDENTIAL_STATUS: Record<string, Label> = {
  MISSING: { label: 'Missing', tone: 'neutral' },
  SUBMITTED: { label: 'Submitted', tone: 'info' },
  VERIFIED: { label: 'Verified', tone: 'success' },
  EXPIRING: { label: 'Expiring soon', tone: 'warning' },
  EXPIRED: { label: 'Expired', tone: 'danger' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

export const TIMESHEET_STATUS: Record<string, Label> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  SUBMITTED: { label: 'Submitted', tone: 'info' },
  IN_REVIEW: { label: 'In review', tone: 'info' },
  APPROVED: { label: 'Approved', tone: 'success' },
  EXCEPTION: { label: 'Exception', tone: 'warning' },
  HELD_FOR_DOCUMENTATION: { label: 'Held for documentation', tone: 'warning' },
};

export const PAYOUT_STATUS: Record<string, Label> = {
  PENDING: { label: 'Pending', tone: 'neutral' },
  HELD: { label: 'Held', tone: 'warning' },
  READY: { label: 'Ready', tone: 'info' },
  PAID: { label: 'Paid', tone: 'success' },
  FAILED: { label: 'Failed', tone: 'danger' },
};

export const SHIFT_STATUS: Record<string, Label> = {
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  IN_PROGRESS: { label: 'In progress', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};

export const APPROVAL_STEP: Record<string, string> = {
  CLINICAL_EXEC: 'Clinical Executive (clinical hours)',
  OPS_EXEC: 'Operations Executive (non-clinical hours)',
  CC_FINAL: 'Care Coordinator final sign-off',
};

export const CLOCK_BLOCK: Record<string, string> = {
  OUTSIDE_GEOFENCE: 'You are outside the service address area.',
  TOO_EARLY: 'Clock-in opens shortly before the shift starts.',
  SHIFT_ENDED: 'This shift has already ended.',
  CHECKLIST_INCOMPLETE: 'Finish the shift checklist first.',
  RELIEF_NOT_CLOCKED_IN: 'The relief nurse has not clocked in yet.',
  HANDOVER_NOT_TICKED: 'Tick the handover item once you have handed over.',
};

export const ROLE: Record<string, string> = {
  CLINICAL_EXEC: 'Clinical Executive',
  OPS_EXEC: 'Operations Executive',
  CARE_COORDINATOR: 'Care Coordinator',
  MEDICAL_ASSISTANT: 'Medical Assistant',
  BILLING: 'Billing',
  AUDITOR: 'Auditor',
};

export const labelOf = (map: Record<string, Label>, key: string): Label =>
  map[key] ?? { label: key, tone: 'neutral' };
