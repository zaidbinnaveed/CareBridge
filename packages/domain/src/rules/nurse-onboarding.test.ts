import { describe, expect, it } from 'vitest';
import { NURSE_STAGES, type CredentialType } from '../enums.ts';
import { nurseStageMachine } from '../state-machines/nurse.ts';
import type { CredentialFacts } from './credentials.ts';
import {
  benchApprovalGate,
  benchHoldSourceFor,
  isAssignableStage,
  liftExecutiveHoldGate,
  releaseFromExpiryHoldGate,
  transitionNurse,
  type NurseFacts,
} from './nurse-onboarding.ts';

const TYPES: CredentialType[] = ['LICENCE', 'CPR', 'TB', 'BACKGROUND'];
const at = (iso: string) => new Date(iso);
const all = (status: CredentialFacts['status'], verifiedAt?: Date): CredentialFacts[] =>
  TYPES.map((type) => ({ type, status, expiresOn: '2028-01-01', verifiedAt: verifiedAt ?? null }));
const withType = (
  creds: CredentialFacts[],
  type: CredentialType,
  patch: Partial<CredentialFacts>,
) => creds.map((c) => (c.type === type ? { ...c, ...patch } : c));

const SIGNED = at('2027-01-01T00:00:00Z');
const base: NurseFacts = {
  stage: 'APPLIED',
  credentials: all('MISSING'),
  contractorAgreementSignedAt: null,
  privacyAcknowledgementSignedAt: null,
};
const benchReady: Omit<NurseFacts, 'stage'> = {
  credentials: all('VERIFIED', at('2027-01-01T00:00:00Z')),
  contractorAgreementSignedAt: SIGNED,
  privacyAcknowledgementSignedAt: SIGNED,
};

describe('BR-1 only Bench Approved nurses are assignable', () => {
  it.each(NURSE_STAGES)('%s', (stage) => {
    expect(isAssignableStage(stage)).toBe(stage === 'BENCH_APPROVED');
  });
});

describe('nurse stage path: applicant reaches Bench Approved (acceptance criterion 1)', () => {
  it('Applied -> Credentialing needs documents for all four credentials', () => {
    expect(transitionNurse(base, 'DOCUMENTS_UPLOADED')).toMatchObject({ ok: false });
    expect(
      transitionNurse({ ...base, credentials: all('SUBMITTED') }, 'DOCUMENTS_UPLOADED'),
    ).toEqual({ ok: true, from: 'APPLIED', to: 'CREDENTIALING' });
  });

  it('Credentialing -> Contract Sent needs all four verified', () => {
    const facts = { ...base, stage: 'CREDENTIALING' as const, credentials: all('SUBMITTED') };
    expect(transitionNurse(facts, 'CREDENTIALS_VERIFIED')).toMatchObject({ ok: false });
    expect(
      transitionNurse({ ...facts, credentials: all('VERIFIED') }, 'CREDENTIALS_VERIFIED'),
    ).toMatchObject({ ok: true, to: 'CONTRACT_SENT' });
  });

  it('BR-2 Contract Sent -> Bench Approved needs both agreements signed and four credentials verified', () => {
    const facts: NurseFacts = { ...base, stage: 'CONTRACT_SENT', credentials: all('VERIFIED') };
    expect(benchApprovalGate(facts)).toEqual([
      'contractor agreement not signed',
      'privacy acknowledgement not signed',
    ]);
    expect(
      transitionNurse({ ...facts, contractorAgreementSignedAt: SIGNED }, 'AGREEMENTS_SIGNED'),
    ).toMatchObject({ ok: false });
    expect(
      transitionNurse({ stage: 'CONTRACT_SENT', ...benchReady }, 'AGREEMENTS_SIGNED'),
    ).toMatchObject({
      ok: true,
      to: 'BENCH_APPROVED',
    });
  });

  it('cannot skip stages', () => {
    expect(transitionNurse({ stage: 'APPLIED', ...benchReady }, 'AGREEMENTS_SIGNED')).toMatchObject(
      {
        ok: false,
      },
    );
  });
});

describe('Bench Hold from a credential expiry (BR-3, BR-5)', () => {
  const heldAt = at('2027-03-01T00:00:00Z');
  const expiryHold: NurseFacts = {
    stage: 'BENCH_HOLD',
    ...benchReady,
    benchHold: { source: 'CREDENTIAL_EXPIRY', startedAt: heldAt },
  };

  it('BR-3 an expired credential moves Bench Approved to Bench Hold, recorded as an expiry hold', () => {
    const facts: NurseFacts = {
      stage: 'BENCH_APPROVED',
      ...benchReady,
      credentials: withType(benchReady.credentials as CredentialFacts[], 'LICENCE', {
        status: 'EXPIRED',
      }),
    };
    expect(transitionNurse(facts, 'CREDENTIAL_EXPIRED')).toMatchObject({
      ok: true,
      to: 'BENCH_HOLD',
    });
    expect(benchHoldSourceFor('CREDENTIAL_EXPIRED')).toBe('CREDENTIAL_EXPIRY');
  });

  it('BR-5 leaving needs ALL four credentials re-verified after the hold, not just the expired one', () => {
    const oneRenewed = {
      ...expiryHold,
      credentials: withType(all('VERIFIED', at('2027-01-01T00:00:00Z')), 'LICENCE', {
        verifiedAt: at('2027-03-05T00:00:00Z'),
      }),
    };
    expect(releaseFromExpiryHoldGate(oneRenewed)).toEqual([
      'CPR not re-verified since the hold began',
      'TB not re-verified since the hold began',
      'BACKGROUND not re-verified since the hold began',
    ]);
    const allRenewed = { ...expiryHold, credentials: all('VERIFIED', at('2027-03-05T00:00:00Z')) };
    expect(transitionNurse(allRenewed, 'RECREDENTIALED')).toMatchObject({
      ok: true,
      to: 'BENCH_APPROVED',
    });
  });

  it('an executive cannot lift an expiry hold without full re-credentialing', () => {
    expect(transitionNurse(expiryHold, 'EXEC_LIFT_HOLD', { reason: 'urgent need' })).toMatchObject({
      ok: false,
      reason: expect.stringContaining('full re-credentialing'),
    });
  });
});

describe('Bench Hold set by an executive (owner decision 2026-11-27)', () => {
  const heldAt = at('2027-03-01T00:00:00Z');
  const execHold: NurseFacts = {
    stage: 'BENCH_HOLD',
    ...benchReady,
    benchHold: { source: 'EXECUTIVE', startedAt: heldAt },
  };

  it('EXEC_HOLD records an executive hold and needs a reason', () => {
    expect(benchHoldSourceFor('EXEC_HOLD')).toBe('EXECUTIVE');
    const approved: NurseFacts = { stage: 'BENCH_APPROVED', ...benchReady };
    expect(transitionNurse(approved, 'EXEC_HOLD')).toMatchObject({ ok: false });
    expect(transitionNurse(approved, 'EXEC_HOLD', { reason: 'conduct review' })).toMatchObject({
      ok: true,
      to: 'BENCH_HOLD',
    });
  });

  it('an executive lifts it with a recorded reason; no re-verification when none is chosen', () => {
    expect(liftExecutiveHoldGate(execHold, {})).toEqual(['a reason is required']);
    expect(transitionNurse(execHold, 'EXEC_LIFT_HOLD', { reason: 'review closed' })).toMatchObject({
      ok: true,
      to: 'BENCH_APPROVED',
    });
  });

  it('the executive chooses which credentials must be re-verified first', () => {
    const input = { reason: 'review closed', reverify: ['BACKGROUND', 'TB'] as CredentialType[] };
    expect(liftExecutiveHoldGate(execHold, input)).toEqual([
      'BACKGROUND not re-verified since the hold began',
      'TB not re-verified since the hold began',
    ]);
    const reverified = {
      ...execHold,
      credentials: withType(
        withType(all('VERIFIED', at('2027-01-01T00:00:00Z')), 'BACKGROUND', {
          verifiedAt: at('2027-03-04T00:00:00Z'),
        }),
        'TB',
        { verifiedAt: at('2027-03-04T00:00:00Z') },
      ),
    };
    expect(transitionNurse(reverified, 'EXEC_LIFT_HOLD', input)).toMatchObject({ ok: true });
  });

  it('full re-credentialing is not the route for an executive hold', () => {
    const allRenewed = { ...execHold, credentials: all('VERIFIED', at('2027-03-05T00:00:00Z')) };
    expect(transitionNurse(allRenewed, 'RECREDENTIALED')).toMatchObject({ ok: false });
  });

  it('still requires BR-2 (a nurse forced onto hold mid-onboarding cannot be lifted onto the bench)', () => {
    const midOnboarding: NurseFacts = { ...execHold, contractorAgreementSignedAt: null };
    expect(transitionNurse(midOnboarding, 'EXEC_LIFT_HOLD', { reason: 'ok' })).toMatchObject({
      ok: false,
    });
  });
});

describe('Inactive and reactivation (owner decision 2026-11-27)', () => {
  const reactivatedAt = at('2027-06-01T00:00:00Z');

  it('Bench Hold -> Inactive by executive decision, with a reason', () => {
    const hold: NurseFacts = {
      stage: 'BENCH_HOLD',
      ...benchReady,
      benchHold: { source: 'EXECUTIVE', startedAt: at('2027-03-01T00:00:00Z') },
    };
    expect(transitionNurse(hold, 'EXEC_INACTIVATE', { reason: 'left the agency' })).toMatchObject({
      ok: true,
      to: 'INACTIVE',
    });
  });

  it('an executive reactivates: the nurse returns to Credentialing', () => {
    const inactive: NurseFacts = { stage: 'INACTIVE', ...benchReady };
    expect(transitionNurse(inactive, 'EXEC_REACTIVATE')).toMatchObject({ ok: false });
    expect(transitionNurse(inactive, 'EXEC_REACTIVATE', { reason: 'rejoining' })).toEqual({
      ok: true,
      from: 'INACTIVE',
      to: 'CREDENTIALING',
    });
  });

  it('after reactivation, old verifications and signatures do not count', () => {
    const reactivated: NurseFacts = { stage: 'CREDENTIALING', ...benchReady, reactivatedAt };
    expect(transitionNurse(reactivated, 'CREDENTIALS_VERIFIED')).toMatchObject({ ok: false });

    const reverified: NurseFacts = {
      ...reactivated,
      credentials: all('VERIFIED', at('2027-06-02T00:00:00Z')),
    };
    expect(transitionNurse(reverified, 'CREDENTIALS_VERIFIED')).toMatchObject({
      ok: true,
      to: 'CONTRACT_SENT',
    });

    const contractSent: NurseFacts = { ...reverified, stage: 'CONTRACT_SENT' };
    expect(benchApprovalGate(contractSent)).toEqual([
      'contractor agreement not re-signed since reactivation',
      'privacy acknowledgement not re-signed since reactivation',
    ]);
    const reSigned: NurseFacts = {
      ...contractSent,
      contractorAgreementSignedAt: at('2027-06-03T00:00:00Z'),
      privacyAcknowledgementSignedAt: at('2027-06-03T00:00:00Z'),
    };
    expect(transitionNurse(reSigned, 'AGREEMENTS_SIGNED')).toMatchObject({
      ok: true,
      to: 'BENCH_APPROVED',
    });
  });

  it.each(['APPLIED', 'CREDENTIALING', 'CONTRACT_SENT', 'BENCH_APPROVED'] as const)(
    'executives can force Bench Hold and Inactive from %s',
    (stage) => {
      expect(nurseStageMachine.next(stage, 'EXEC_HOLD')).toMatchObject({
        ok: true,
        to: 'BENCH_HOLD',
      });
      expect(nurseStageMachine.next(stage, 'EXEC_INACTIVATE')).toMatchObject({
        ok: true,
        to: 'INACTIVE',
      });
    },
  );

  it('no stage is terminal any more', () => {
    expect(nurseStageMachine.terminalStates).toEqual([]);
  });
});
