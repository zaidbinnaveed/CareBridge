/**
 * Timesheets: N-5.1, N-5.4, BR-9 (variance -> Exception), BR-10 (three-step
 * approval chain), BR-11 (documentation hold).
 */
import type { ApprovalDecision, ApprovalStep, NurseRoleTier, TimesheetStatus } from '../enums.ts';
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
// N-5.4 edit rules and submission
// ---------------------------------------------------------------------------

export interface TimesheetFacts {
  readonly status: TimesheetStatus;
  /** Set on first approval; the nurse can no longer edit after this. */
  readonly lockedAt: Date | null;
}

/** N-5.4: editable only while Draft or returned as Exception, and never after the first approval. */
export function canNurseEditTimesheet(ts: TimesheetFacts): boolean {
  return (ts.status === 'DRAFT' || ts.status === 'EXCEPTION') && ts.lockedAt === null;
}

/** N-5.1 + BR-9: submit, then route to Exception if the variance is beyond tolerance. */
export function submitTimesheet(
  ts: TimesheetFacts,
  variance: { readonly varianceMinutes: number; readonly toleranceMin?: number },
): TransitionResult<TimesheetStatus> {
  const submitted = timesheetMachine.next(ts.status, 'SUBMIT');
  if (!submitted.ok) return submitted;
  if (!exceedsVarianceTolerance(variance.varianceMinutes, variance.toleranceMin)) return submitted;
  const exception = timesheetMachine.next(submitted.to, 'VARIANCE_EXCEPTION');
  return exception.ok ? { ok: true, from: ts.status, to: exception.to } : exception;
}

// ---------------------------------------------------------------------------
// BR-10 approval chain and BR-11 documentation hold
// ---------------------------------------------------------------------------

export interface ApprovalRecord {
  readonly step: ApprovalStep;
  readonly decision: ApprovalDecision;
  readonly at: Date;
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

/** Only decisions after the latest return/rejection count (a resubmission restarts the chain). */
export function approvalProgress(
  minutes: TimesheetMinutes,
  approvals: readonly ApprovalRecord[],
): ApprovalProgress {
  const required = requiredApprovalSteps(minutes);
  const sorted = [...approvals].sort((a, b) => a.at.getTime() - b.at.getTime());
  const lastReset = sorted.findLastIndex((a) => a.decision !== 'APPROVED');
  const current = sorted.slice(lastReset + 1);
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
      readonly approvalsComplete: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/** BR-10 + BR-11: records one approver's decision and returns the resulting status. */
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
    return { ok: true, status, lock: false, approvalsComplete: false };
  }

  const after = approvalProgress(ts, [...ts.approvals, input]);
  if (after.complete) {
    fire(
      ts.documentationComplete ? 'APPROVALS_COMPLETE' : 'APPROVALS_COMPLETE_AWAITING_DOCUMENTATION',
    );
  }
  return { ok: true, status, lock: ts.lockedAt === null, approvalsComplete: after.complete };
}

/** BR-11: the clinical record system reported documentation complete for the shift. */
export function onDocumentationComplete(
  status: TimesheetStatus,
): TransitionResult<TimesheetStatus> {
  return timesheetMachine.next(status, 'DOCUMENTATION_COMPLETE');
}
