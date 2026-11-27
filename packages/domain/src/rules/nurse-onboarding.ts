/**
 * Nurse stage gates and bench eligibility: BR-1, BR-2, BR-5 (+ the
 * Applied -> Credentialing -> Contract Sent steps of the stage diagram).
 */
import { CREDENTIAL_TYPES, type NurseStage } from '../enums.ts';
import { nurseStageMachine, type NurseEvent } from '../state-machines/nurse.ts';
import type { TransitionResult } from '../state-machines/machine.ts';
import {
  allFourCredentialsValid,
  isValidCredentialStatus,
  type CredentialFacts,
} from './credentials.ts';

export interface NurseFacts {
  readonly stage: NurseStage;
  readonly credentials: readonly CredentialFacts[];
  readonly contractorAgreementSigned: boolean;
  readonly privacyAcknowledgementSigned: boolean;
  /** When the current Bench Hold began; required to leave Bench Hold (BR-5). */
  readonly benchHoldStartedAt?: Date | null;
}

/** BR-1: only Bench Approved nurses can be assigned to new shifts. */
export function isAssignableStage(stage: NurseStage): boolean {
  return stage === 'BENCH_APPROVED';
}

/** Applied -> Credentialing: a document has been uploaded for each of the four credentials. */
export function allFourCredentialsSubmitted(credentials: readonly CredentialFacts[]): boolean {
  return CREDENTIAL_TYPES.every((type) =>
    credentials.some((c) => c.type === type && c.status !== 'MISSING' && c.status !== 'REJECTED'),
  );
}

/** BR-2: both agreements signed and all four credentials verified. */
export function benchApprovalGate(facts: NurseFacts): string[] {
  const missing: string[] = [];
  if (!facts.contractorAgreementSigned) missing.push('contractor agreement not signed');
  if (!facts.privacyAcknowledgementSigned) missing.push('privacy acknowledgement not signed');
  if (!allFourCredentialsValid(facts.credentials))
    missing.push('not all four credentials verified');
  return missing;
}

/**
 * BR-5: leaving Bench Hold needs FULL re-credentialing: all four credentials
 * verified again after the hold began (not just the one that expired), plus
 * the BR-2 bench requirements.
 */
export function releaseFromBenchHoldGate(facts: NurseFacts): string[] {
  const missing = benchApprovalGate(facts);
  const heldAt = facts.benchHoldStartedAt;
  if (!heldAt) return [...missing, 'bench hold start time unknown'];
  for (const type of CREDENTIAL_TYPES) {
    const reverified = facts.credentials.some(
      (c) =>
        c.type === type &&
        isValidCredentialStatus(c.status) &&
        c.verifiedAt != null &&
        c.verifiedAt.getTime() >= heldAt.getTime(),
    );
    if (!reverified) missing.push(`${type} not re-verified since the hold began`);
  }
  return missing;
}

/** Gate for each event; an empty list means the gate is met. */
export function nurseEventGate(event: NurseEvent, facts: NurseFacts): string[] {
  switch (event) {
    case 'DOCUMENTS_UPLOADED':
      return allFourCredentialsSubmitted(facts.credentials)
        ? []
        : ['documents not uploaded for all four credentials'];
    case 'CREDENTIALS_VERIFIED':
      return allFourCredentialsValid(facts.credentials)
        ? []
        : ['not all four credentials verified'];
    case 'AGREEMENTS_SIGNED':
      return benchApprovalGate(facts);
    case 'CREDENTIAL_EXPIRED':
      return facts.credentials.some((c) => c.status === 'EXPIRED') ? [] : ['no expired credential'];
    case 'RECREDENTIALED':
      return releaseFromBenchHoldGate(facts);
    case 'EXEC_HOLD':
    case 'EXEC_INACTIVATE':
      // Executive decisions: permission is checked by the policy module
      // (nurse.forceHoldOrInactive), not by facts.
      return [];
  }
}

/** Moves a nurse through the stage machine, enforcing the event's gate. */
export function transitionNurse(
  facts: NurseFacts,
  event: NurseEvent,
): TransitionResult<NurseStage> {
  const step = nurseStageMachine.next(facts.stage, event);
  if (!step.ok) return step;
  const missing = nurseEventGate(event, facts);
  return missing.length === 0
    ? step
    : { ok: false, from: facts.stage, reason: `${event} blocked: ${missing.join('; ')}` };
}
