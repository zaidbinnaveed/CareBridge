/**
 * Nurse stage machine (master plan, "Phase 1 – Nursing Professional Portal",
 * plus the owner's decisions of 2026-11-27):
 *
 *   Applied --(documents uploaded)--> Credentialing --(4 credentials verified)--> Contract Sent
 *     --(agreement + privacy signed)--> Bench Approved   [only assignable stage]
 *   Bench Approved --(credential expires or exec hold)--> Bench Hold
 *   Bench Hold     --(full re-credentialing; expiry holds)--> Bench Approved
 *   Bench Hold     --(exec lifts with reason; exec holds)--> Bench Approved
 *   Bench Hold     --(exec decision)-------------------> Inactive
 *   Inactive       --(exec reactivates)----------------> Credentialing
 *
 * Executives can also force Bench Hold or Inactive at any stage. A
 * reactivated nurse must re-verify all four credentials and re-sign both
 * agreements. Gates for each event live in rules/nurse-onboarding.ts.
 */
import { NURSE_STAGES, type NurseStage } from '../enums.ts';
import { defineStateMachine, type Transition } from './machine.ts';

export const NURSE_EVENTS = [
  'DOCUMENTS_UPLOADED',
  'CREDENTIALS_VERIFIED',
  'AGREEMENTS_SIGNED',
  'CREDENTIAL_EXPIRED',
  'EXEC_HOLD',
  'RECREDENTIALED',
  'EXEC_LIFT_HOLD',
  'EXEC_INACTIVATE',
  'EXEC_REACTIVATE',
] as const;
export type NurseEvent = (typeof NURSE_EVENTS)[number];

const PRE_INACTIVE: readonly NurseStage[] = NURSE_STAGES.filter((s) => s !== 'INACTIVE');

export const NURSE_TRANSITIONS: readonly Transition<NurseStage, NurseEvent>[] = [
  { from: 'APPLIED', event: 'DOCUMENTS_UPLOADED', to: 'CREDENTIALING' },
  { from: 'CREDENTIALING', event: 'CREDENTIALS_VERIFIED', to: 'CONTRACT_SENT' },
  { from: 'CONTRACT_SENT', event: 'AGREEMENTS_SIGNED', to: 'BENCH_APPROVED' },
  { from: 'BENCH_APPROVED', event: 'CREDENTIAL_EXPIRED', to: 'BENCH_HOLD' },
  { from: 'BENCH_HOLD', event: 'RECREDENTIALED', to: 'BENCH_APPROVED' },
  { from: 'BENCH_HOLD', event: 'EXEC_LIFT_HOLD', to: 'BENCH_APPROVED' },
  { from: 'INACTIVE', event: 'EXEC_REACTIVATE', to: 'CREDENTIALING' },
  // Executives may force Bench Hold from any stage before it...
  ...(['APPLIED', 'CREDENTIALING', 'CONTRACT_SENT', 'BENCH_APPROVED'] as const).map((from) => ({
    from,
    event: 'EXEC_HOLD' as const,
    to: 'BENCH_HOLD' as const,
  })),
  // ...and Inactive from any stage.
  ...PRE_INACTIVE.map((from) => ({
    from,
    event: 'EXEC_INACTIVATE' as const,
    to: 'INACTIVE' as const,
  })),
];

export const nurseStageMachine = defineStateMachine(
  'NurseStage',
  NURSE_STAGES,
  NURSE_EVENTS,
  NURSE_TRANSITIONS,
);
