import { describe, expect, it } from 'vitest';
import { NURSE_ROLE_TIERS } from '../enums.ts';
import { ROLE_TIER_RANK, checkRoleTier } from './shifts.ts';

// Owner decision 2026-11-28: exact tier match by default; a Care Coordinator
// may override to a HIGHER tier only, with a recorded reason. Never lower.
describe('role tier match and override', () => {
  it('ranks RN > LPN > CNA', () => {
    expect(ROLE_TIER_RANK.RN).toBeGreaterThan(ROLE_TIER_RANK.LPN);
    expect(ROLE_TIER_RANK.LPN).toBeGreaterThan(ROLE_TIER_RANK.CNA);
  });

  it.each(NURSE_ROLE_TIERS)('exact match (%s) needs no override', (tier) => {
    expect(checkRoleTier(tier, tier)).toEqual({ ok: true, overridden: false });
    // An override on an exact match is not recorded as an override.
    expect(checkRoleTier(tier, tier, { reason: 'x' })).toEqual({ ok: true, overridden: false });
  });

  it('a higher tier without an override is refused', () => {
    expect(checkRoleTier('LPN', 'RN')).toMatchObject({ ok: false, code: 'TIER_MISMATCH' });
    expect(checkRoleTier('CNA', 'LPN')).toMatchObject({ ok: false, code: 'TIER_MISMATCH' });
  });

  it('a higher tier with a reason is allowed and returns the trimmed reason', () => {
    expect(checkRoleTier('LPN', 'RN', { reason: '  no LPN free tonight ' })).toEqual({
      ok: true,
      overridden: true,
      reason: 'no LPN free tonight',
    });
    expect(checkRoleTier('CNA', 'RN', { reason: 'family request' })).toMatchObject({
      ok: true,
      overridden: true,
    });
  });

  it('an override needs a non-blank reason', () => {
    expect(checkRoleTier('LPN', 'RN', { reason: '   ' })).toMatchObject({
      ok: false,
      code: 'OVERRIDE_REASON_REQUIRED',
    });
  });

  it('a LOWER tier is never allowed, with or without an override', () => {
    for (const [shiftTier, nurseTier] of [
      ['RN', 'LPN'],
      ['RN', 'CNA'],
      ['LPN', 'CNA'],
    ] as const) {
      expect(checkRoleTier(shiftTier, nurseTier)).toMatchObject({ ok: false, code: 'LOWER_TIER' });
      expect(checkRoleTier(shiftTier, nurseTier, { reason: 'urgent' })).toMatchObject({
        ok: false,
        code: 'LOWER_TIER',
      });
    }
  });
});
