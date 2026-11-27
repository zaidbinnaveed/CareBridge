/**
 * Explicit transition tables (master plan: "implement as explicit transition
 * tables in packages/domain, never as free-text status updates").
 *
 * A machine only knows which (state, event) pairs are legal. Business gates
 * (e.g. "all four credentials verified") are separate pure functions that the
 * rule modules check before firing an event.
 */

export interface Transition<S extends string, E extends string> {
  readonly from: S;
  readonly event: E;
  readonly to: S;
}

export type TransitionResult<S extends string> =
  | { readonly ok: true; readonly from: S; readonly to: S }
  | { readonly ok: false; readonly from: S; readonly reason: string };

export interface StateMachine<S extends string, E extends string> {
  readonly name: string;
  readonly states: readonly S[];
  readonly events: readonly E[];
  readonly transitions: readonly Transition<S, E>[];
  /** States with no outgoing transitions. */
  readonly terminalStates: readonly S[];
  next(from: S, event: E): TransitionResult<S>;
  can(from: S, event: E): boolean;
  eventsFrom(state: S): E[];
}

export function defineStateMachine<S extends string, E extends string>(
  name: string,
  states: readonly S[],
  events: readonly E[],
  transitions: readonly Transition<S, E>[],
): StateMachine<S, E> {
  const table = new Map<string, S>();
  for (const t of transitions) {
    if (!states.includes(t.from) || !states.includes(t.to)) {
      throw new Error(`${name}: unknown state in ${t.from} --${t.event}--> ${t.to}`);
    }
    if (!events.includes(t.event)) throw new Error(`${name}: unknown event ${t.event}`);
    const key = `${t.from}|${t.event}`;
    if (table.has(key)) throw new Error(`${name}: duplicate transition ${t.from} --${t.event}-->`);
    table.set(key, t.to);
  }
  const terminalStates = states.filter((s) => !transitions.some((t) => t.from === s));

  return {
    name,
    states,
    events,
    transitions,
    terminalStates,
    next(from, event) {
      const to = table.get(`${from}|${event}`);
      return to === undefined
        ? { ok: false, from, reason: `${name}: ${event} is not allowed from ${from}` }
        : { ok: true, from, to };
    },
    can(from, event) {
      return table.has(`${from}|${event}`);
    },
    eventsFrom(state) {
      return transitions.filter((t) => t.from === state).map((t) => t.event);
    },
  };
}
