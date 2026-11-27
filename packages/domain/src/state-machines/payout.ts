/**
 * Payout state machine (master plan: Pending -> Held (with reason) -> Ready
 * -> Paid, or Failed).
 *
 * A payout can only become Ready when it has no stored hold reasons (BR-12).
 * A failed rail submission can be retried (Failed -> Ready); see open questions.
 */
import { PAYOUT_STATUSES, type PayoutHoldReason, type PayoutStatus } from '../enums.ts';
import { defineStateMachine, type Transition, type TransitionResult } from './machine.ts';

export const PAYOUT_EVENTS = ['HOLD', 'MARK_READY', 'RELEASE', 'PAY', 'FAIL', 'RETRY'] as const;
export type PayoutEvent = (typeof PAYOUT_EVENTS)[number];

export const PAYOUT_TRANSITIONS: readonly Transition<PayoutStatus, PayoutEvent>[] = [
  { from: 'PENDING', event: 'HOLD', to: 'HELD' },
  { from: 'PENDING', event: 'MARK_READY', to: 'READY' },
  { from: 'HELD', event: 'RELEASE', to: 'READY' },
  { from: 'READY', event: 'HOLD', to: 'HELD' },
  { from: 'READY', event: 'PAY', to: 'PAID' },
  { from: 'READY', event: 'FAIL', to: 'FAILED' },
  { from: 'FAILED', event: 'RETRY', to: 'READY' },
];

export const payoutMachine = defineStateMachine(
  'Payout',
  PAYOUT_STATUSES,
  PAYOUT_EVENTS,
  PAYOUT_TRANSITIONS,
);

export function transitionPayout(
  status: PayoutStatus,
  event: PayoutEvent,
  facts: { readonly holdReasons: readonly PayoutHoldReason[] },
): TransitionResult<PayoutStatus> {
  const step = payoutMachine.next(status, event);
  if (!step.ok) return step;
  const hasReasons = facts.holdReasons.length > 0;
  if ((event === 'MARK_READY' || event === 'RELEASE' || event === 'RETRY') && hasReasons) {
    return {
      ok: false,
      from: status,
      reason: `${event} blocked: hold reasons ${facts.holdReasons.join(', ')}`,
    };
  }
  if (event === 'HOLD' && !hasReasons) {
    return { ok: false, from: status, reason: 'HOLD needs at least one stored hold reason' };
  }
  return step;
}
