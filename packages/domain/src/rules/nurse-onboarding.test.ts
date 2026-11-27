import { describe, expect, it } from 'vitest';
import { NURSE_STAGES, type CredentialType } from '../enums.ts';
import { nurseStageMachine } from '../state-machines/nurse.ts';
import type { CredentialFacts } from './credentials.ts';
import {
  benchApprovalGate,
  isAssignableStage,
  releaseFromBenchHoldGate,
  transitionNurse,
  type NurseFacts,
} from './nurse-onboarding.ts';

const TYPES: CredentialType[] = ['LICENCE', 'CPR', 'TB', 'BACKGROUND'];
const all = (status: CredentialFacts['status'], verifiedAt?: Date): CredentialFacts[] =>
  TYPES.map((type) => ({ type, status, expiresOn: '2028-01-01', verifiedAt: verifiedAt ?? null }));

const base: NurseFacts = {
  stage: 'APPLIED',
  credentials: all('MISSING'),
  contractorAgreementSigned: false,
  privacyAcknowledgementSigned: false,
};

describe('BR-1 only Bench Approved nurses are assignable', () => {
  it.each(NURSE_STAGES)('%s', (stage) => {
    expect(isAssignableStage(stage)).toBe(stage === 'BENCH_APPROVED');
  });
});

describe('nurse stage path: applicant reaches Bench Approved (acceptance criterion 1)', () => {
  it('Applied -> Credentialing needs documents for all four credentials', () => {
    expect(transitionNurse(base, 'DOCUMENTS_UPLOADED')).toMatchObject({ ok: false });
    const uploaded = { ...base, credentials: all('SUBMITTED') };
    expect(transitionNurse(uploaded, 'DOCUMENTS_UPLOADED')).toEqual({
      ok: true,
      from: 'APPLIED',
      to: 'CREDENTIALING',
    });
  });

  it('Credentialing -> Contract Sent needs all four verified', () => {
    const facts = { ...base, stage: 'CREDENTIALING' as const, credentials: all('SUBMITTED') };
    expect(transitionNurse(facts, 'CREDENTIALS_VERIFIED')).toMatchObject({ ok: false });
    expect(
      transitionNurse({ ...facts, credentials: all('VERIFIED') }, 'CREDENTIALS_VERIFIED'),
    ).toMatchObject({
      ok: true,
      to: 'CONTRACT_SENT',
    });
  });

  it('BR-2 Contract Sent -> Bench Approved needs both agreements signed and four credentials verified', () => {
    const facts: NurseFacts = { ...base, stage: 'CONTRACT_SENT', credentials: all('VERIFIED') };
    expect(benchApprovalGate(facts)).toEqual([
      'contractor agreement not signed',
      'privacy acknowledgement not signed',
    ]);
    expect(
      transitionNurse({ ...facts, contractorAgreementSigned: true }, 'AGREEMENTS_SIGNED'),
    ).toMatchObject({
      ok: false,
    });
    expect(
      transitionNurse(
        { ...facts, contractorAgreementSigned: true, privacyAcknowledgementSigned: true },
        'AGREEMENTS_SIGNED',
      ),
    ).toMatchObject({ ok: true, to: 'BENCH_APPROVED' });
  });

  it('cannot skip stages', () => {
    const ready: NurseFacts = {
      ...base,
      credentials: all('VERIFIED'),
      contractorAgreementSigned: true,
      privacyAcknowledgementSigned: true,
    };
    expect(transitionNurse(ready, 'AGREEMENTS_SIGNED')).toMatchObject({ ok: false });
  });
});

describe('Bench Hold and Inactive', () => {
  const heldAt = new Date('2027-03-01T00:00:00Z');
  const onHold: NurseFacts = {
    stage: 'BENCH_HOLD',
    credentials: all('VERIFIED', new Date('2027-01-01T00:00:00Z')),
    contractorAgreementSigned: true,
    privacyAcknowledgementSigned: true,
    benchHoldStartedAt: heldAt,
  };

  it('BR-3 an expired credential moves Bench Approved to Bench Hold', () => {
    const facts: NurseFacts = {
      ...onHold,
      stage: 'BENCH_APPROVED',
      credentials: [...all('VERIFIED').slice(1), { type: 'LICENCE', status: 'EXPIRED' }],
    };
    expect(transitionNurse(facts, 'CREDENTIAL_EXPIRED')).toMatchObject({
      ok: true,
      to: 'BENCH_HOLD',
    });
  });

  it('BR-5 leaving Bench Hold needs ALL four credentials re-verified after the hold, not just one', () => {
    const oneRenewed: NurseFacts = {
      ...onHold,
      credentials: [
        ...all('VERIFIED', new Date('2027-01-01T00:00:00Z')).slice(1),
        { type: 'LICENCE', status: 'VERIFIED', verifiedAt: new Date('2027-03-05T00:00:00Z') },
      ],
    };
    expect(releaseFromBenchHoldGate(oneRenewed)).toEqual([
      'CPR not re-verified since the hold began',
      'TB not re-verified since the hold began',
      'BACKGROUND not re-verified since the hold began',
    ]);
    expect(transitionNurse(oneRenewed, 'RECREDENTIALED')).toMatchObject({ ok: false });

    const allRenewed = {
      ...onHold,
      credentials: all('VERIFIED', new Date('2027-03-05T00:00:00Z')),
    };
    expect(transitionNurse(allRenewed, 'RECREDENTIALED')).toMatchObject({
      ok: true,
      to: 'BENCH_APPROVED',
    });
  });

  it('Bench Hold -> Inactive by executive decision', () => {
    expect(transitionNurse(onHold, 'EXEC_INACTIVATE')).toMatchObject({ ok: true, to: 'INACTIVE' });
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

  it('Inactive is terminal', () => {
    expect(nurseStageMachine.terminalStates).toEqual(['INACTIVE']);
  });
});
