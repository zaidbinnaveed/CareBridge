/**
 * Go-Live Gate (master plan, "Privacy and compliance boundaries" #8).
 *
 * Real patient data is blocked until every item on the Go-Live Gate board is
 * green. The app checks the ALLOW_REAL_PHI environment flag at startup and
 * refuses to start if real PHI is requested while the gate is not satisfied.
 *
 * M0 stub: the GoLiveGate board does not exist yet (its table arrives in M1 and
 * is only completed in Phase 6), so the board status is hard-wired to "nothing
 * green". That means ALLOW_REAL_PHI=true always refuses to start for now.
 */

export const GO_LIVE_GATE_ITEMS = [
  'baa-hosting',
  'baa-database',
  'baa-e-signature',
  'baa-sms',
  'baa-payments',
  'baa-payouts',
  'clinical-record-connection',
  'payment-merchant',
  'payout-rail',
  'background-check-vendor',
  'rate-seed',
] as const;

export type GoLiveGateItem = (typeof GO_LIVE_GATE_ITEMS)[number];

export interface GoLiveGateStatus {
  /** Items that are confirmed green on the board. */
  readonly greenItems: ReadonlySet<GoLiveGateItem>;
}

export type AllowRealPhiFlag =
  | { readonly valid: true; readonly allowRealPhi: boolean }
  | { readonly valid: false; readonly raw: string };

/**
 * Parses ALLOW_REAL_PHI. Unset or empty means false (the safe default).
 * Only the exact strings "true" and "false" are accepted; anything else is
 * invalid so that typos like "ture" or "1" fail closed instead of guessing.
 */
export function parseAllowRealPhi(raw: string | undefined): AllowRealPhiFlag {
  if (raw === undefined) return { valid: true, allowRealPhi: false };
  const value = raw.trim();
  if (value === '' || value === 'false') return { valid: true, allowRealPhi: false };
  if (value === 'true') return { valid: true, allowRealPhi: true };
  return { valid: false, raw };
}

/** Items still blocking go-live, in board order. */
export function missingGoLiveGateItems(status: GoLiveGateStatus): GoLiveGateItem[] {
  return GO_LIVE_GATE_ITEMS.filter((item) => !status.greenItems.has(item));
}

/**
 * M0 stub of the Go-Live Gate board: nothing is green yet.
 * Replace with a read of the GoLiveGate table once it exists.
 */
export function stubGoLiveGateStatus(): GoLiveGateStatus {
  return { greenItems: new Set() };
}

export type PhiStartupDecision =
  | { readonly allowStart: true; readonly realPhiEnabled: boolean }
  | { readonly allowStart: false; readonly reason: string };

export function evaluatePhiStartupGate(
  rawFlag: string | undefined,
  gateStatus: GoLiveGateStatus,
): PhiStartupDecision {
  const flag = parseAllowRealPhi(rawFlag);
  if (!flag.valid) {
    return {
      allowStart: false,
      reason: `ALLOW_REAL_PHI must be "true" or "false" (got ${JSON.stringify(flag.raw)}). Refusing to start.`,
    };
  }
  if (!flag.allowRealPhi) return { allowStart: true, realPhiEnabled: false };

  const missing = missingGoLiveGateItems(gateStatus);
  if (missing.length > 0) {
    return {
      allowStart: false,
      reason:
        'ALLOW_REAL_PHI=true but the Go-Live Gate is not satisfied. ' +
        `Outstanding items: ${missing.join(', ')}. Refusing to start.`,
    };
  }
  return { allowStart: true, realPhiEnabled: true };
}

export class PhiGateError extends Error {
  override readonly name = 'PhiGateError';
}

/** Throws PhiGateError when startup must be refused. */
export function assertPhiStartupGate(
  rawFlag: string | undefined,
  gateStatus: GoLiveGateStatus = stubGoLiveGateStatus(),
): void {
  const decision = evaluatePhiStartupGate(rawFlag, gateStatus);
  if (!decision.allowStart) throw new PhiGateError(decision.reason);
}
