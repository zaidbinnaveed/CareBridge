/**
 * Episode of Care state machine (master plan, "Core domain model"):
 *
 *   Intake -> Discovery -> Quoted -> Contracted -> Active <-> Paused -> Closed
 *
 * Each forward move is hard-blocked until its gate is met. The plan defines
 * activation in detail: Contracted -> Active needs a signed agreement, a
 * verified payment method and a funded retainer.
 */
import { EPISODE_STAGES, type EpisodeStage } from '../enums.ts';
import { defineStateMachine, type Transition, type TransitionResult } from './machine.ts';

export const EPISODE_EVENTS = [
  'START_DISCOVERY',
  'SEND_QUOTE',
  'SIGN_AGREEMENT',
  'ACTIVATE',
  'PAUSE',
  'RESUME',
  'CLOSE',
] as const;
export type EpisodeEvent = (typeof EPISODE_EVENTS)[number];

export const EPISODE_TRANSITIONS: readonly Transition<EpisodeStage, EpisodeEvent>[] = [
  { from: 'INTAKE', event: 'START_DISCOVERY', to: 'DISCOVERY' },
  { from: 'DISCOVERY', event: 'SEND_QUOTE', to: 'QUOTED' },
  { from: 'QUOTED', event: 'SIGN_AGREEMENT', to: 'CONTRACTED' },
  { from: 'CONTRACTED', event: 'ACTIVATE', to: 'ACTIVE' },
  { from: 'ACTIVE', event: 'PAUSE', to: 'PAUSED' },
  { from: 'PAUSED', event: 'RESUME', to: 'ACTIVE' },
  { from: 'ACTIVE', event: 'CLOSE', to: 'CLOSED' },
  { from: 'PAUSED', event: 'CLOSE', to: 'CLOSED' },
];

export const episodeMachine = defineStateMachine(
  'Episode',
  EPISODE_STAGES,
  EPISODE_EVENTS,
  EPISODE_TRANSITIONS,
);

export interface EpisodeGateFacts {
  readonly intakeComplete?: boolean;
  readonly quoteReady?: boolean;
  readonly agreementSigned: boolean;
  readonly paymentMethodVerified: boolean;
  readonly retainerBalanceCents: number;
  readonly retainerTargetCents: number;
}

/** Retainer is funded when the ledger balance covers the agreed target (and a target exists). */
export function isRetainerFunded(balanceCents: number, targetCents: number): boolean {
  return targetCents > 0 && balanceCents >= targetCents;
}

/** Balance of an append-only retainer ledger (signed amounts in cents). */
export function retainerBalanceCents(entries: readonly { readonly amountCents: number }[]): number {
  return entries.reduce((sum, e) => sum + e.amountCents, 0);
}

/** Gate for an episode event; an empty list means the gate is met. */
export function episodeEventGate(event: EpisodeEvent, facts: EpisodeGateFacts): string[] {
  switch (event) {
    case 'START_DISCOVERY':
      return facts.intakeComplete === true ? [] : ['intake and screening incomplete'];
    case 'SEND_QUOTE':
      return facts.quoteReady === true ? [] : ['completed assessment and a priced quote required'];
    case 'SIGN_AGREEMENT':
      return facts.agreementSigned ? [] : ['agreement not signed'];
    case 'ACTIVATE': {
      const missing: string[] = [];
      if (!facts.agreementSigned) missing.push('agreement not signed');
      if (!facts.paymentMethodVerified) missing.push('payment method not verified');
      if (!isRetainerFunded(facts.retainerBalanceCents, facts.retainerTargetCents)) {
        missing.push('retainer not funded');
      }
      return missing;
    }
    default:
      return [];
  }
}

export function transitionEpisode(
  stage: EpisodeStage,
  event: EpisodeEvent,
  facts: EpisodeGateFacts,
): TransitionResult<EpisodeStage> {
  const step = episodeMachine.next(stage, event);
  if (!step.ok) return step;
  const missing = episodeEventGate(event, facts);
  return missing.length === 0
    ? step
    : { ok: false, from: stage, reason: `${event} blocked: ${missing.join('; ')}` };
}
