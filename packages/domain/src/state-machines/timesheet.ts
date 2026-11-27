/**
 * Timesheet state machine (master plan: Draft -> Submitted -> In review ->
 * Approved, with side states Exception and Held for documentation).
 *
 * Which event fires is decided by rules/timesheets.ts: variance on submit
 * (BR-9), the three-step approval chain (BR-10) and the documentation hold
 * (BR-11).
 */
import { TIMESHEET_STATUSES, type TimesheetStatus } from '../enums.ts';
import { defineStateMachine, type Transition } from './machine.ts';

export const TIMESHEET_EVENTS = [
  /** Nurse submits (first time, or after fixing an Exception). */
  'SUBMIT',
  /** Clocked vs scheduled variance beyond tolerance (BR-9). */
  'VARIANCE_EXCEPTION',
  /** Staff start the approval chain. */
  'BEGIN_REVIEW',
  /**
   * Care Coordinator accepts a VARIANCE exception as is and sends it on for
   * approval (guarded: a returned timesheet cannot be accepted, see
   * rules/timesheets.ts `acceptVarianceException`).
   */
  'ACCEPT_EXCEPTION',
  /**
   * An approver returns or rejects it: it goes back to Exception, all earlier
   * approvals are cleared and it is unlocked for the nurse to edit; the chain
   * restarts on the next SUBMIT.
   */
  'RETURN',
  /** All approval steps done and documentation already complete. */
  'APPROVALS_COMPLETE',
  /** All approval steps done but the documentation flag is missing (BR-11). */
  'APPROVALS_COMPLETE_AWAITING_DOCUMENTATION',
  /** Clinical record system reports documentation complete (BR-11). */
  'DOCUMENTATION_COMPLETE',
] as const;
export type TimesheetEvent = (typeof TIMESHEET_EVENTS)[number];

export const TIMESHEET_TRANSITIONS: readonly Transition<TimesheetStatus, TimesheetEvent>[] = [
  { from: 'DRAFT', event: 'SUBMIT', to: 'SUBMITTED' },
  { from: 'EXCEPTION', event: 'SUBMIT', to: 'SUBMITTED' },
  { from: 'SUBMITTED', event: 'VARIANCE_EXCEPTION', to: 'EXCEPTION' },
  { from: 'SUBMITTED', event: 'BEGIN_REVIEW', to: 'IN_REVIEW' },
  { from: 'EXCEPTION', event: 'ACCEPT_EXCEPTION', to: 'IN_REVIEW' },
  { from: 'IN_REVIEW', event: 'RETURN', to: 'EXCEPTION' },
  { from: 'IN_REVIEW', event: 'APPROVALS_COMPLETE', to: 'APPROVED' },
  {
    from: 'IN_REVIEW',
    event: 'APPROVALS_COMPLETE_AWAITING_DOCUMENTATION',
    to: 'HELD_FOR_DOCUMENTATION',
  },
  { from: 'HELD_FOR_DOCUMENTATION', event: 'DOCUMENTATION_COMPLETE', to: 'APPROVED' },
];

export const timesheetMachine = defineStateMachine(
  'Timesheet',
  TIMESHEET_STATUSES,
  TIMESHEET_EVENTS,
  TIMESHEET_TRANSITIONS,
);
