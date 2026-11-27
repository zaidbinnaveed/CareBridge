import { describe, expect, it } from 'vitest';
import {
  GO_LIVE_GATE_ITEMS,
  PhiGateError,
  assertPhiStartupGate,
  evaluatePhiStartupGate,
  missingGoLiveGateItems,
  parseAllowRealPhi,
  stubGoLiveGateStatus,
  type GoLiveGateStatus,
} from './go-live-gate.ts';

const allGreen: GoLiveGateStatus = { greenItems: new Set(GO_LIVE_GATE_ITEMS) };

describe('parseAllowRealPhi', () => {
  it.each([undefined, '', '  ', 'false', ' false '])('treats %j as false', (raw) => {
    expect(parseAllowRealPhi(raw)).toEqual({ valid: true, allowRealPhi: false });
  });

  it('accepts exactly "true"', () => {
    expect(parseAllowRealPhi('true')).toEqual({ valid: true, allowRealPhi: true });
  });

  it.each(['TRUE', 'True', '1', 'yes', 'ture', '0', 'no'])('rejects %j as invalid', (raw) => {
    expect(parseAllowRealPhi(raw)).toEqual({ valid: false, raw });
  });
});

describe('stubGoLiveGateStatus', () => {
  it('reports every gate item as outstanding', () => {
    expect(missingGoLiveGateItems(stubGoLiveGateStatus())).toEqual([...GO_LIVE_GATE_ITEMS]);
  });
});

describe('evaluatePhiStartupGate', () => {
  it('allows start without real PHI when the flag is false', () => {
    expect(evaluatePhiStartupGate('false', stubGoLiveGateStatus())).toEqual({
      allowStart: true,
      realPhiEnabled: false,
    });
  });

  it('allows start without real PHI when the flag is unset', () => {
    expect(evaluatePhiStartupGate(undefined, stubGoLiveGateStatus())).toEqual({
      allowStart: true,
      realPhiEnabled: false,
    });
  });

  it('refuses start when the flag is true and the gate is not satisfied', () => {
    const decision = evaluatePhiStartupGate('true', stubGoLiveGateStatus());
    expect(decision.allowStart).toBe(false);
    if (!decision.allowStart) expect(decision.reason).toContain('baa-hosting');
  });

  it('refuses start when even one gate item is outstanding', () => {
    const greenItems = new Set(GO_LIVE_GATE_ITEMS.filter((i) => i !== 'rate-seed'));
    const decision = evaluatePhiStartupGate('true', { greenItems });
    expect(decision).toMatchObject({ allowStart: false });
    if (!decision.allowStart) expect(decision.reason).toContain('rate-seed');
  });

  it('refuses start on an invalid flag value', () => {
    expect(evaluatePhiStartupGate('yes', allGreen)).toMatchObject({ allowStart: false });
  });

  it('allows real PHI only when every gate item is green', () => {
    expect(evaluatePhiStartupGate('true', allGreen)).toEqual({
      allowStart: true,
      realPhiEnabled: true,
    });
  });
});

describe('assertPhiStartupGate', () => {
  it('throws PhiGateError for ALLOW_REAL_PHI=true with the M0 stub board', () => {
    expect(() => assertPhiStartupGate('true')).toThrow(PhiGateError);
  });

  it('does not throw for ALLOW_REAL_PHI=false', () => {
    expect(() => assertPhiStartupGate('false')).not.toThrow();
  });
});
