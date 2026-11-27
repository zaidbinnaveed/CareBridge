/**
 * Nurse stage gates and bench eligibility: BR-1, BR-2, BR-5, plus the owner's
 * decisions of 2026-11-27:
 *   - Full re-credentialing is required only when the hold came from a
 *     credential expiry (BR-5).
 *   - An executive-initiated hold is lifted by an executive with a recorded
 *     reason; the executive chooses which credentials (if any) must be
 *     re-verified first.
 *   - An Inactive nurse can be reactivated by an executive: back to
 *     Credentialing, then all four credentials re-verified and both agreements
 *     re-signed (only verifications and signatures after reactivation count).
 */
import {
  CREDENTIAL_TYPES,
  type BenchHoldSource,
  type CredentialType,
  type NurseStage,
} from '../enums.ts';
import type { TransitionResult } from '../state-machines/machine.ts';
import { nurseStageMachine, type NurseEvent } from '../state-machines/nurse.ts';
import { isValidCredentialStatus, type CredentialFacts } from './credentials.ts';

export interface NurseFacts {
  readonly stage: NurseStage;
  readonly credentials: readonly CredentialFacts[];
  readonly contractorAgreementSignedAt: Date | null;
  readonly privacyAcknowledgementSignedAt: Date | null;
  /** The current Bench Hold, if any: where it came from and when it began. */
  readonly benchHold?: { readonly source: BenchHoldSource; readonly startedAt: Date } | null;
  /** Set when an executive reactivated an Inactive nurse. */
  readonly reactivatedAt?: Date | null;
}

/** Executive input for EXEC_* events. */
export interface NurseEventInput {
  /** Required for every executive action; recorded in the audit log. */
  readonly reason?: string;
  /** EXEC_LIFT_HOLD: credentials the executive requires to be re-verified first. */
  readonly reverify?: readonly CredentialType[];
}

const atOrAfter = (when: Date | null | undefined, since: Date | null | undefined) =>
  when != null && (since == null || when.getTime() >= since.getTime());

function validSince(c: CredentialFacts, since: Date | null | undefined): boolean {
  if (!isValidCredentialStatus(c.status)) return false;
  return since == null || atOrAfter(c.verifiedAt, since);
}

/** Credential types not verified (or not verified since `since`). */
function typesNotValidSince(
  credentials: readonly CredentialFacts[],
  types: readonly CredentialType[],
  since: Date | null | undefined,
): CredentialType[] {
  return types.filter((type) => !credentials.some((c) => c.type === type && validSince(c, since)));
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

/**
 * BR-2: both agreements signed and all four credentials verified. After a
 * reactivation, only signatures and verifications since then count.
 */
export function benchApprovalGate(facts: NurseFacts): string[] {
  const since = facts.reactivatedAt;
  const missing: string[] = [];
  if (!atOrAfter(facts.contractorAgreementSignedAt, since)) {
    missing.push(
      since
        ? 'contractor agreement not re-signed since reactivation'
        : 'contractor agreement not signed',
    );
  }
  if (!atOrAfter(facts.privacyAcknowledgementSignedAt, since)) {
    missing.push(
      since
        ? 'privacy acknowledgement not re-signed since reactivation'
        : 'privacy acknowledgement not signed',
    );
  }
  const unverified = typesNotValidSince(facts.credentials, CREDENTIAL_TYPES, since);
  if (unverified.length > 0) {
    missing.push(
      since
        ? `not re-verified since reactivation: ${unverified.join(', ')}`
        : 'not all four credentials verified',
    );
  }
  return missing;
}

/** BR-5: leaving a credential-expiry hold needs all four credentials re-verified after it began. */
export function releaseFromExpiryHoldGate(facts: NurseFacts): string[] {
  const hold = facts.benchHold;
  if (!hold) return ['no bench hold recorded'];
  if (hold.source !== 'CREDENTIAL_EXPIRY') {
    return ['this hold was set by an executive; an executive must lift it'];
  }
  const missing = benchApprovalGate(facts);
  for (const type of typesNotValidSince(facts.credentials, CREDENTIAL_TYPES, hold.startedAt)) {
    missing.push(`${type} not re-verified since the hold began`);
  }
  return missing;
}

/** Executive lifts an executive-initiated hold, with a reason and chosen re-verifications. */
export function liftExecutiveHoldGate(facts: NurseFacts, input: NurseEventInput = {}): string[] {
  const hold = facts.benchHold;
  if (!hold) return ['no bench hold recorded'];
  if (hold.source !== 'EXECUTIVE') {
    return ['a credential-expiry hold needs full re-credentialing, not an executive lift'];
  }
  const missing: string[] = [];
  if (!input.reason || input.reason.trim() === '') missing.push('a reason is required');
  missing.push(...benchApprovalGate(facts));
  for (const type of typesNotValidSince(facts.credentials, input.reverify ?? [], hold.startedAt)) {
    missing.push(`${type} not re-verified since the hold began`);
  }
  return missing;
}

const requireReason = (input: NurseEventInput): string[] =>
  input.reason && input.reason.trim() !== '' ? [] : ['a reason is required'];

/** Gate for each event; an empty list means the gate is met. */
export function nurseEventGate(
  event: NurseEvent,
  facts: NurseFacts,
  input: NurseEventInput = {},
): string[] {
  switch (event) {
    case 'DOCUMENTS_UPLOADED':
      return allFourCredentialsSubmitted(facts.credentials)
        ? []
        : ['documents not uploaded for all four credentials'];
    case 'CREDENTIALS_VERIFIED': {
      const unverified = typesNotValidSince(
        facts.credentials,
        CREDENTIAL_TYPES,
        facts.reactivatedAt,
      );
      return unverified.length === 0 ? [] : [`not verified: ${unverified.join(', ')}`];
    }
    case 'AGREEMENTS_SIGNED':
      return benchApprovalGate(facts);
    case 'CREDENTIAL_EXPIRED':
      return facts.credentials.some((c) => c.status === 'EXPIRED') ? [] : ['no expired credential'];
    case 'RECREDENTIALED':
      return releaseFromExpiryHoldGate(facts);
    case 'EXEC_LIFT_HOLD':
      return liftExecutiveHoldGate(facts, input);
    case 'EXEC_HOLD':
    case 'EXEC_INACTIVATE':
    case 'EXEC_REACTIVATE':
      // Executive decisions: permission is checked by the policy module
      // (nurse.forceHoldOrInactive); the gate only demands a recorded reason.
      return requireReason(input);
  }
}

/** Moves a nurse through the stage machine, enforcing the event's gate. */
export function transitionNurse(
  facts: NurseFacts,
  event: NurseEvent,
  input: NurseEventInput = {},
): TransitionResult<NurseStage> {
  const step = nurseStageMachine.next(facts.stage, event);
  if (!step.ok) return step;
  const missing = nurseEventGate(event, facts, input);
  return missing.length === 0
    ? step
    : { ok: false, from: facts.stage, reason: `${event} blocked: ${missing.join('; ')}` };
}

/** Which hold source a transition into Bench Hold records. */
export function benchHoldSourceFor(event: NurseEvent): BenchHoldSource | null {
  if (event === 'CREDENTIAL_EXPIRED') return 'CREDENTIAL_EXPIRY';
  if (event === 'EXEC_HOLD') return 'EXECUTIVE';
  return null;
}
