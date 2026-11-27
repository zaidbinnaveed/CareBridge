import { describe, expect, it } from 'vitest';
import { EPISODE_STAGES, NURSE_STAGES, PAYOUT_STATUSES, TIMESHEET_STATUSES } from '../enums.ts';
import {
  episodeEventGate,
  episodeMachine,
  isRetainerFunded,
  retainerBalanceCents,
  transitionEpisode,
} from './episode.ts';
import { defineStateMachine, type StateMachine } from './machine.ts';
import { nurseStageMachine } from './nurse.ts';
import { payoutMachine, transitionPayout } from './payout.ts';
import { timesheetMachine } from './timesheet.ts';

/** Every legal (from, event, to) triple, as a sorted list of strings. */
const edges = (m: StateMachine<string, string>) =>
  m.transitions.map((t) => `${t.from} --${t.event}--> ${t.to}`).sort();

/** Asserts that every (state, event) pair NOT in the table is refused. */
function expectOnlyTableTransitions(m: StateMachine<string, string>) {
  for (const state of m.states) {
    for (const event of m.events) {
      const listed = m.transitions.find((t) => t.from === state && t.event === event);
      const result = m.next(state, event);
      expect(result.ok, `${m.name}: ${state} + ${event}`).toBe(Boolean(listed));
      if (listed && result.ok) expect(result.to).toBe(listed.to);
    }
  }
}

describe('generic transition table', () => {
  it('rejects duplicate (state, event) pairs and unknown states/events', () => {
    expect(() =>
      defineStateMachine(
        'X',
        ['A', 'B'],
        ['GO'],
        [
          { from: 'A', event: 'GO', to: 'B' },
          { from: 'A', event: 'GO', to: 'A' },
        ],
      ),
    ).toThrow(/duplicate/);
    expect(() =>
      defineStateMachine('X', ['A'], ['GO'], [{ from: 'A', event: 'GO', to: 'Z' as 'A' }]),
    ).toThrow(/unknown state/);
    expect(() =>
      defineStateMachine('X', ['A'], ['GO'], [{ from: 'A', event: 'STOP' as 'GO', to: 'A' }]),
    ).toThrow(/unknown event/);
  });
});

describe('Episode state machine: Intake -> Discovery -> Quoted -> Contracted -> Active <-> Paused -> Closed', () => {
  it('has exactly the plan transitions', () => {
    expect(edges(episodeMachine)).toEqual(
      [
        'INTAKE --START_DISCOVERY--> DISCOVERY',
        'DISCOVERY --SEND_QUOTE--> QUOTED',
        'QUOTED --SIGN_AGREEMENT--> CONTRACTED',
        'CONTRACTED --ACTIVATE--> ACTIVE',
        'ACTIVE --PAUSE--> PAUSED',
        'PAUSED --RESUME--> ACTIVE',
        'ACTIVE --CLOSE--> CLOSED',
        'PAUSED --CLOSE--> CLOSED',
      ].sort(),
    );
    expect(episodeMachine.states).toEqual(EPISODE_STAGES);
    expect(episodeMachine.terminalStates).toEqual(['CLOSED']);
    expectOnlyTableTransitions(episodeMachine);
  });

  const funded = {
    agreementSigned: true,
    paymentMethodVerified: true,
    retainerBalanceCents: 500_000,
    retainerTargetCents: 500_000,
  };

  it('Contracted -> Active is hard-blocked until agreement signed, payment method verified and retainer funded', () => {
    expect(transitionEpisode('CONTRACTED', 'ACTIVATE', funded)).toEqual({
      ok: true,
      from: 'CONTRACTED',
      to: 'ACTIVE',
    });
    expect(
      episodeEventGate('ACTIVATE', {
        agreementSigned: false,
        paymentMethodVerified: false,
        retainerBalanceCents: 100,
        retainerTargetCents: 500_000,
      }),
    ).toEqual(['agreement not signed', 'payment method not verified', 'retainer not funded']);
    expect(
      transitionEpisode('CONTRACTED', 'ACTIVATE', { ...funded, retainerBalanceCents: 499_999 }),
    ).toMatchObject({ ok: false, reason: expect.stringContaining('retainer not funded') });
  });

  it('cannot skip a stage even with every gate met', () => {
    expect(transitionEpisode('QUOTED', 'ACTIVATE', funded)).toMatchObject({ ok: false });
    expect(transitionEpisode('INTAKE', 'CLOSE', funded)).toMatchObject({ ok: false });
  });

  it('retainer balance comes from the append-only ledger', () => {
    expect(retainerBalanceCents([{ amountCents: 500_000 }, { amountCents: -120_000 }])).toBe(
      380_000,
    );
    expect(isRetainerFunded(380_000, 500_000)).toBe(false);
    expect(isRetainerFunded(0, 0)).toBe(false);
  });
});

describe('Timesheet state machine: Draft -> Submitted -> In review -> Approved (+ Exception, Held for documentation)', () => {
  it('has exactly the designed transitions', () => {
    expect(edges(timesheetMachine)).toEqual(
      [
        'DRAFT --SUBMIT--> SUBMITTED',
        'EXCEPTION --SUBMIT--> SUBMITTED',
        'SUBMITTED --VARIANCE_EXCEPTION--> EXCEPTION',
        'SUBMITTED --BEGIN_REVIEW--> IN_REVIEW',
        'EXCEPTION --ACCEPT_EXCEPTION--> IN_REVIEW',
        'IN_REVIEW --RETURN--> EXCEPTION',
        'IN_REVIEW --APPROVALS_COMPLETE--> APPROVED',
        'IN_REVIEW --APPROVALS_COMPLETE_AWAITING_DOCUMENTATION--> HELD_FOR_DOCUMENTATION',
        'HELD_FOR_DOCUMENTATION --DOCUMENTATION_COMPLETE--> APPROVED',
      ].sort(),
    );
    expect(timesheetMachine.states).toEqual(TIMESHEET_STATUSES);
    expect(timesheetMachine.terminalStates).toEqual(['APPROVED']);
    expectOnlyTableTransitions(timesheetMachine);
  });

  it('there is no path to Approved that skips review', () => {
    expect(timesheetMachine.can('DRAFT', 'APPROVALS_COMPLETE')).toBe(false);
    expect(timesheetMachine.can('SUBMITTED', 'APPROVALS_COMPLETE')).toBe(false);
    expect(timesheetMachine.can('EXCEPTION', 'DOCUMENTATION_COMPLETE')).toBe(false);
  });
});

describe('Payout state machine: Pending -> Held (with reason) -> Ready -> Paid, or Failed', () => {
  it('has exactly the designed transitions', () => {
    expect(edges(payoutMachine)).toEqual(
      [
        'PENDING --HOLD--> HELD',
        'PENDING --MARK_READY--> READY',
        'HELD --RELEASE--> READY',
        'READY --HOLD--> HELD',
        'READY --PAY--> PAID',
        'READY --FAIL--> FAILED',
        'FAILED --RETRY--> READY',
      ].sort(),
    );
    expect(payoutMachine.states).toEqual(PAYOUT_STATUSES);
    expect(payoutMachine.terminalStates).toEqual(['PAID']);
    expectOnlyTableTransitions(payoutMachine);
  });

  it('BR-12 Held needs a stored reason, and Ready is blocked while any reason remains', () => {
    expect(transitionPayout('PENDING', 'HOLD', { holdReasons: [] })).toMatchObject({ ok: false });
    expect(
      transitionPayout('PENDING', 'HOLD', { holdReasons: ['TAX_FORMS_INCOMPLETE'] }),
    ).toMatchObject({
      ok: true,
      to: 'HELD',
    });
    expect(
      transitionPayout('HELD', 'RELEASE', { holdReasons: ['TAX_FORMS_INCOMPLETE'] }),
    ).toMatchObject({
      ok: false,
    });
    expect(transitionPayout('HELD', 'RELEASE', { holdReasons: [] })).toMatchObject({
      ok: true,
      to: 'READY',
    });
    expect(
      transitionPayout('PENDING', 'MARK_READY', { holdReasons: ['HOURS_NOT_APPROVED'] }),
    ).toMatchObject({
      ok: false,
    });
  });

  it('a held payout can never be paid directly', () => {
    expect(transitionPayout('HELD', 'PAY', { holdReasons: [] })).toMatchObject({ ok: false });
  });
});

describe('Nurse stage machine table', () => {
  it('lists the stages in order and keeps every non-terminal stage reachable', () => {
    expect(nurseStageMachine.states).toEqual(NURSE_STAGES);
    const reachable = new Set(['APPLIED', ...nurseStageMachine.transitions.map((t) => t.to)]);
    expect([...reachable].sort()).toEqual([...NURSE_STAGES].sort());
    expectOnlyTableTransitions(nurseStageMachine);
  });
});
