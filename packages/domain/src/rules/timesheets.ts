/**
 * Timesheets: N-5.1, N-5.4, BR-9 (variance -> Exception), BR-10 (three-step
 * approval chain), BR-11 (documentation hold).
 *
 * Owner decision 2026-11-27: if any approver returns (or rejects) a
 * timesheet, all earlier approvals are cleared, the timesheet is unlocked so
 * the nurse can edit it, and the chain restarts on resubmission.
 */
import type {
  ApprovalDecision,
  ApprovalStep,
  NurseRoleTier,
  TimesheetExceptionReason,
  TimesheetStatus,
} from '../enums.ts';
import { can, type Action, type Actor } from '../policy/policy.ts';
import type { TransitionResult } from '../state-machines/machine.ts';
import { timesheetMachine, type TimesheetEvent } from '../state-machines/timesheet.ts';
import { minutesBetween } from '../time.ts';

// ---------------------------------------------------------------------------
// N-5.1 prefill and BR-9 variance
// ---------------------------------------------------------------------------

/**
 * Hours prefill from clock events. The nurse then marks hours clinical or
 * non-clinical; the default follows master-plan assumption 6 (RN/LPN default
 * clinical, CNA default non-clinical).
 */
export function prefillTimesheetMinutes(input: {
  readonly clockIn: Date;
  readonly clockOut: Date;
  readonly roleTier: NurseRoleTier;
}): { clinicalMinutes: number; nonClinicalMinutes: number } {
  const worked = Math.max(0, minutesBetween(input.clockIn, input.clockOut));
  return input.roleTier === 'CNA'
    ? { clinicalMinutes: 0, nonClinicalMinutes: worked }
    : { clinicalMinutes: worked, nonClinicalMinutes: 0 };
}

/** BR-9: clocked minutes minus scheduled minutes (positive = worked longer). */
export function clockVarianceMinutes(input: {
  readonly scheduledStart: Date;
  readonly scheduledEnd: Date;
  readonly clockIn: Date;
  readonly clockOut: Date;
}): number {
  return (
    minutesBetween(input.clockIn, input.clockOut) -
    minutesBetween(input.scheduledStart, input.scheduledEnd)
  );
}

/** BR-9: variance beyond tolerance (default 15 min, SystemSetting) goes to Exception. */
export function exceedsVarianceTolerance(varianceMinutes: number, toleranceMin = 15): boolean {
  return Math.abs(varianceMinutes) > toleranceMin;
}

// ---------------------------------------------------------------------------
// N-5.4 edit rules, submission and Exceptions
// ---------------------------------------------------------------------------

export interface TimesheetFacts {
  readonly status: TimesheetStatus;
  /** Set on first approval; cleared again when the timesheet is returned. */
  readonly lockedAt: Date | null;
  /** Why it is in Exception, when it is. */
  readonly exceptionReason?: TimesheetExceptionReason | null;
}

/**
 * N-5.4: editable only while Draft or in Exception (variance, or returned by
 * an approver), and never while locked by an approval.
 */
export function canNurseEditTimesheet(ts: TimesheetFacts): boolean {
  return (ts.status === 'DRAFT' || ts.status === 'EXCEPTION') && ts.lockedAt === null;
}

export type SubmitResult =
  | {
      readonly ok: true;
      readonly from: TimesheetStatus;
      readonly to: TimesheetStatus;
      readonly exceptionReason: TimesheetExceptionReason | null;
    }
  | { readonly ok: false; readonly from: TimesheetStatus; readonly reason: string };

/** N-5.1 + BR-9: submit, then route to Exception if the variance is beyond tolerance. */
export function submitTimesheet(
  ts: TimesheetFacts,
  variance: { readonly varianceMinutes: number; readonly toleranceMin?: number },
): SubmitResult {
  if (ts.lockedAt !== null) {
    return { ok: false, from: ts.status, reason: 'timesheet is locked by an approval' };
  }
  const submitted = timesheetMachine.next(ts.status, 'SUBMIT');
  if (!submitted.ok) return submitted;
  if (!exceedsVarianceTolerance(variance.varianceMinutes, variance.toleranceMin)) {
    return { ok: true, from: ts.status, to: submitted.to, exceptionReason: null };
  }
  const exception = timesheetMachine.next(submitted.to, 'VARIANCE_EXCEPTION');
  return exception.ok
    ? { ok: true, from: ts.status, to: exception.to, exceptionReason: 'VARIANCE' }
    : exception;
}

/**
 * BR-9: the Care Coordinator may accept a VARIANCE exception as is and send
 * it on for approval. A RETURNED timesheet must be fixed and resubmitted by
 * the nurse instead.
 */
export function acceptVarianceException(ts: TimesheetFacts): TransitionResult<TimesheetStatus> {
  if (ts.status === 'EXCEPTION' && ts.exceptionReason !== 'VARIANCE') {
    return {
      ok: false,
      from: ts.status,
      reason:
        'only a variance exception can be accepted; a returned timesheet goes back to the nurse',
    };
  }
  return timesheetMachine.next(ts.status, 'ACCEPT_EXCEPTION');
}

// ---------------------------------------------------------------------------
// BR-10 approval chain and BR-11 documentation hold
// ---------------------------------------------------------------------------

export interface ApprovalRecord {
  readonly step: ApprovalStep;
  readonly decision: ApprovalDecision;
  readonly at: Date;
  /** Set when a later return cleared this record; cleared records no longer count. */
  readonly clearedAt?: Date | null;
}

export interface TimesheetMinutes {
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
}

const EXEC_STEPS: readonly ApprovalStep[] = ['CLINICAL_EXEC', 'OPS_EXEC'];

/**
 * BR-10: clinical hours need Clinical Exec approval, non-clinical hours need Ops
 * Exec approval, then Care Coordinator final sign-off. A family never approves.
 */
export function requiredApprovalSteps(minutes: TimesheetMinutes): ApprovalStep[] {
  const steps: ApprovalStep[] = [];
  if (minutes.clinicalMinutes > 0) steps.push('CLINICAL_EXEC');
  if (minutes.nonClinicalMinutes > 0) steps.push('OPS_EXEC');
  steps.push('CC_FINAL');
  return steps;
}

export interface ApprovalProgress {
  readonly required: ApprovalStep[];
  readonly approved: ApprovalStep[];
  /** Steps that can be acted on now: exec steps in any order, then CC final. */
  readonly available: ApprovalStep[];
  readonly complete: boolean;
}

/** Only approvals that have not been cleared by a return count. */
export function approvalProgress(
  minutes: TimesheetMinutes,
  approvals: readonly ApprovalRecord[],
): ApprovalProgress {
  const required = requiredApprovalSteps(minutes);
  const current = approvals.filter((a) => !a.clearedAt && a.decision === 'APPROVED');
  const approved = required.filter((s) => current.some((a) => a.step === s));
  const pending = required.filter((s) => !approved.includes(s));
  const pendingExec = pending.filter((s) => EXEC_STEPS.includes(s));
  const available = pendingExec.length > 0 ? pendingExec : pending;
  return { required, approved, available, complete: pending.length === 0 };
}

const STEP_ACTION: Record<ApprovalStep, Action> = {
  CLINICAL_EXEC: 'timesheet.approve.clinical',
  OPS_EXEC: 'timesheet.approve.nonClinical',
  CC_FINAL: 'timesheet.signoff.final',
};

export interface ApprovalState extends TimesheetFacts, TimesheetMinutes {
  readonly approvals: readonly ApprovalRecord[];
  /** Flag from the clinical record system for this shift (BR-11). */
  readonly documentationComplete: boolean;
}

export type ApprovalOutcome =
  | {
      readonly ok: true;
      readonly status: TimesheetStatus;
      /** True on the first approval: set Timesheet.lockedAt now (N-5.4). */
      readonly lock: boolean;
      /** True on a return: clear lockedAt so the nurse can edit again. */
      readonly unlock: boolean;
      /** True on a return: mark every earlier approval (and this decision) as cleared. */
      readonly clearApprovals: boolean;
      readonly exceptionReason: TimesheetExceptionReason | null;
      readonly approvalsComplete: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/** BR-10 + BR-11: records one approver's decision and returns the resulting state changes. */
export function recordApproval(
  ts: ApprovalState,
  input: {
    readonly actor: Actor;
    readonly step: ApprovalStep;
    readonly decision: ApprovalDecision;
    readonly at: Date;
  },
): ApprovalOutcome {
  if (ts.status !== 'SUBMITTED' && ts.status !== 'IN_REVIEW') {
    return {
      ok: false,
      reason: `timesheet is ${ts.status}; approvals need Submitted or In review`,
    };
  }
  if (!can(input.actor, STEP_ACTION[input.step], {})) {
    return { ok: false, reason: `actor may not act on step ${input.step}` };
  }
  const progress = approvalProgress(ts, ts.approvals);
  if (!progress.available.includes(input.step)) {
    return {
      ok: false,
      reason: progress.required.includes(input.step)
        ? `step ${input.step} is not available yet (waiting on ${progress.available.join(', ')})`
        : `step ${input.step} is not required for this timesheet`,
    };
  }

  let status: TimesheetStatus = ts.status;
  const fire = (event: TimesheetEvent) => {
    const r = timesheetMachine.next(status, event);
    if (!r.ok) throw new Error(r.reason);
    status = r.to;
  };
  if (status === 'SUBMITTED') fire('BEGIN_REVIEW');

  if (input.decision !== 'APPROVED') {
    fire('RETURN');
    return {
      ok: true,
      status,
      lock: false,
      unlock: true,
      clearApprovals: true,
      exceptionReason: 'RETURNED',
      approvalsComplete: false,
    };
  }

  const after = approvalProgress(ts, [...ts.approvals, input]);
  if (after.complete) {
    fire(
      ts.documentationComplete ? 'APPROVALS_COMPLETE' : 'APPROVALS_COMPLETE_AWAITING_DOCUMENTATION',
    );
  }
  return {
    ok: true,
    status,
    lock: ts.lockedAt === null,
    unlock: false,
    clearApprovals: false,
    exceptionReason: null,
    approvalsComplete: after.complete,
  };
}

/** BR-11: the clinical record system reported documentation complete for the shift. */
export function onDocumentationComplete(
  status: TimesheetStatus,
): TransitionResult<TimesheetStatus> {
  return timesheetMachine.next(status, 'DOCUMENTATION_COMPLETE');
}

/**
 * N-5.1: hours prefill from clock events and the nurse only marks them
 * clinical or non-clinical, so the split must add up to the clocked minutes.
 */
export function validateTimesheetSplit(
  split: TimesheetMinutes,
  clockedMinutes: number,
): string | null {
  const total = split.clinicalMinutes + split.nonClinicalMinutes;
  return total === clockedMinutes
    ? null
    : `clinical + non-clinical minutes (${total}) must equal the clocked time (${clockedMinutes})`;
}
