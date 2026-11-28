import { describe, expect, it } from 'vitest';
import type { Actor } from '../policy/policy.ts';
import {
  acceptVarianceException,
  approvalProgress,
  canNurseEditTimesheet,
  clockVarianceMinutes,
  exceedsVarianceTolerance,
  onDocumentationComplete,
  prefillTimesheetMinutes,
  recordApproval,
  requiredApprovalSteps,
  submitTimesheet,
  validateTimesheetSplit,
  type ApprovalRecord,
  type ApprovalState,
} from './timesheets.ts';

const t = (iso: string) => new Date(iso);
const staff = (
  role: 'CLINICAL_EXEC' | 'OPS_EXEC' | 'CARE_COORDINATOR' | 'MEDICAL_ASSISTANT',
): Actor => ({
  kind: 'staff',
  staffUserId: role,
  roles: [role],
});
const CE = staff('CLINICAL_EXEC');
const OE = staff('OPS_EXEC');
const CC = staff('CARE_COORDINATOR');
const FAMILY: Actor = { kind: 'family', portalAccountId: 'f', householdId: 'hh' };
const NURSE: Actor = { kind: 'nurse', nurseId: 'n-1' };

describe('N-5.1 hours prefill from clock events', () => {
  const span = { clockIn: t('2027-03-10T08:00:00Z'), clockOut: t('2027-03-10T20:00:00Z') };
  it('RN and LPN default to clinical, CNA to non-clinical (assumption 6)', () => {
    expect(prefillTimesheetMinutes({ ...span, roleTier: 'RN' })).toEqual({
      clinicalMinutes: 720,
      nonClinicalMinutes: 0,
    });
    expect(prefillTimesheetMinutes({ ...span, roleTier: 'LPN' })).toEqual({
      clinicalMinutes: 720,
      nonClinicalMinutes: 0,
    });
    expect(prefillTimesheetMinutes({ ...span, roleTier: 'CNA' })).toEqual({
      clinicalMinutes: 0,
      nonClinicalMinutes: 720,
    });
  });
});

describe('BR-9 clock variance beyond tolerance -> Exception', () => {
  const sched = {
    scheduledStart: t('2027-03-10T08:00:00Z'),
    scheduledEnd: t('2027-03-10T20:00:00Z'),
  };

  it('computes clocked minus scheduled minutes', () => {
    expect(
      clockVarianceMinutes({
        ...sched,
        clockIn: t('2027-03-10T07:50:00Z'),
        clockOut: t('2027-03-10T20:30:00Z'),
      }),
    ).toBe(40);
    expect(
      clockVarianceMinutes({
        ...sched,
        clockIn: t('2027-03-10T08:20:00Z'),
        clockOut: t('2027-03-10T20:00:00Z'),
      }),
    ).toBe(-20);
  });

  it.each([
    [0, false],
    [15, false],
    [-15, false],
    [16, true],
    [-16, true],
  ])('variance %s min (tolerance 15) -> exception=%s', (v, ex) => {
    expect(exceedsVarianceTolerance(v)).toBe(ex);
  });

  it('submitting within tolerance -> Submitted; beyond -> Exception for Care Coordinator review', () => {
    const draft = { status: 'DRAFT' as const, lockedAt: null };
    expect(submitTimesheet(draft, { varianceMinutes: 10 })).toMatchObject({
      ok: true,
      to: 'SUBMITTED',
    });
    expect(submitTimesheet(draft, { varianceMinutes: 30 })).toMatchObject({
      ok: true,
      to: 'EXCEPTION',
    });
    expect(submitTimesheet(draft, { varianceMinutes: 30, toleranceMin: 45 })).toMatchObject({
      to: 'SUBMITTED',
    });
  });

  it('cannot submit an approved timesheet', () => {
    expect(
      submitTimesheet(
        { status: 'APPROVED', lockedAt: t('2027-03-11T00:00:00Z') },
        { varianceMinutes: 0 },
      ),
    ).toMatchObject({ ok: false });
  });
});

describe('N-5.4 edit only while Draft or returned as Exception; locked after first approval', () => {
  it.each([
    ['DRAFT', null, true],
    ['EXCEPTION', null, true],
    ['EXCEPTION', t('2027-03-11T00:00:00Z'), false],
    ['SUBMITTED', null, false],
    ['IN_REVIEW', null, false],
    ['APPROVED', t('2027-03-11T00:00:00Z'), false],
    ['HELD_FOR_DOCUMENTATION', t('2027-03-11T00:00:00Z'), false],
  ] as const)('%s (lockedAt %s) -> editable=%s', (status, lockedAt, editable) => {
    expect(canNurseEditTimesheet({ status, lockedAt })).toBe(editable);
  });
});

describe('BR-10 three-step approval chain', () => {
  it('requires Clinical Exec for clinical hours, Ops Exec for non-clinical, then Care Coordinator', () => {
    expect(requiredApprovalSteps({ clinicalMinutes: 600, nonClinicalMinutes: 0 })).toEqual([
      'CLINICAL_EXEC',
      'CC_FINAL',
    ]);
    expect(requiredApprovalSteps({ clinicalMinutes: 0, nonClinicalMinutes: 480 })).toEqual([
      'OPS_EXEC',
      'CC_FINAL',
    ]);
    expect(requiredApprovalSteps({ clinicalMinutes: 300, nonClinicalMinutes: 300 })).toEqual([
      'CLINICAL_EXEC',
      'OPS_EXEC',
      'CC_FINAL',
    ]);
  });

  const mixed: ApprovalState = {
    status: 'SUBMITTED',
    lockedAt: null,
    clinicalMinutes: 300,
    nonClinicalMinutes: 300,
    approvals: [],
    documentationComplete: false,
  };

  it('acceptance: exec approvals, then CC sign-off, then waits for documentation, then becomes Approved', () => {
    const first = recordApproval(mixed, {
      actor: OE,
      step: 'OPS_EXEC',
      decision: 'APPROVED',
      at: t('2027-03-11T09:00:00Z'),
    });
    expect(first).toEqual({
      ok: true,
      status: 'IN_REVIEW',
      lock: true,
      unlock: false,
      clearApprovals: false,
      exceptionReason: null,
      approvalsComplete: false,
    });

    const afterOe: ApprovalState = {
      ...mixed,
      status: 'IN_REVIEW',
      lockedAt: t('2027-03-11T09:00:00Z'),
      approvals: [{ step: 'OPS_EXEC', decision: 'APPROVED', at: t('2027-03-11T09:00:00Z') }],
    };
    expect(
      recordApproval(afterOe, {
        actor: CC,
        step: 'CC_FINAL',
        decision: 'APPROVED',
        at: t('2027-03-11T10:00:00Z'),
      }),
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('not available yet'),
    });
    const second = recordApproval(afterOe, {
      actor: CE,
      step: 'CLINICAL_EXEC',
      decision: 'APPROVED',
      at: t('2027-03-11T10:00:00Z'),
    });
    expect(second).toMatchObject({
      ok: true,
      status: 'IN_REVIEW',
      lock: false,
      approvalsComplete: false,
    });

    const afterExecs: ApprovalState = {
      ...afterOe,
      approvals: [
        ...afterOe.approvals,
        { step: 'CLINICAL_EXEC', decision: 'APPROVED', at: t('2027-03-11T10:00:00Z') },
      ],
    };
    const third = recordApproval(afterExecs, {
      actor: CC,
      step: 'CC_FINAL',
      decision: 'APPROVED',
      at: t('2027-03-11T11:00:00Z'),
    });
    expect(third).toMatchObject({
      ok: true,
      status: 'HELD_FOR_DOCUMENTATION',
      lock: false,
      approvalsComplete: true,
    });

    // BR-11: stays held until the clinical record system reports documentation complete.
    expect(onDocumentationComplete('HELD_FOR_DOCUMENTATION')).toMatchObject({
      ok: true,
      to: 'APPROVED',
    });
  });

  it('BR-11 goes straight to Approved when documentation is already complete', () => {
    const ready: ApprovalState = {
      ...mixed,
      status: 'IN_REVIEW',
      clinicalMinutes: 600,
      nonClinicalMinutes: 0,
      documentationComplete: true,
      lockedAt: t('2027-03-11T09:00:00Z'),
      approvals: [{ step: 'CLINICAL_EXEC', decision: 'APPROVED', at: t('2027-03-11T09:00:00Z') }],
    };
    expect(
      recordApproval(ready, {
        actor: CC,
        step: 'CC_FINAL',
        decision: 'APPROVED',
        at: t('2027-03-11T10:00:00Z'),
      }),
    ).toMatchObject({
      status: 'APPROVED',
      approvalsComplete: true,
    });
  });

  it('each step needs the right role; a family and a nurse never approve', () => {
    for (const actor of [OE, CC, FAMILY, NURSE, staff('MEDICAL_ASSISTANT')]) {
      expect(
        recordApproval(mixed, {
          actor,
          step: 'CLINICAL_EXEC',
          decision: 'APPROVED',
          at: t('2027-03-11T09:00:00Z'),
        }),
      ).toMatchObject({ ok: false });
    }
    for (const actor of [FAMILY, NURSE]) {
      for (const step of ['OPS_EXEC', 'CC_FINAL'] as const) {
        expect(
          recordApproval(mixed, {
            actor,
            step,
            decision: 'APPROVED',
            at: t('2027-03-11T09:00:00Z'),
          }).ok,
        ).toBe(false);
      }
    }
  });

  it('rejects a step that is not required', () => {
    const clinicalOnly = { ...mixed, nonClinicalMinutes: 0 };
    expect(
      recordApproval(clinicalOnly, {
        actor: OE,
        step: 'OPS_EXEC',
        decision: 'APPROVED',
        at: t('2027-03-11T09:00:00Z'),
      }),
    ).toMatchObject({
      ok: false,
      reason: expect.stringContaining('not required'),
    });
  });

  it('owner decision: a return clears all earlier approvals, unlocks for the nurse, and the chain restarts', () => {
    const approvedByOe: ApprovalRecord = {
      step: 'OPS_EXEC',
      decision: 'APPROVED',
      at: t('2027-03-11T08:00:00Z'),
    };
    const inReview: ApprovalState = {
      ...mixed,
      status: 'IN_REVIEW',
      lockedAt: t('2027-03-11T08:00:00Z'),
      approvals: [approvedByOe],
    };
    expect(canNurseEditTimesheet(inReview)).toBe(false);

    const returned = recordApproval(inReview, {
      actor: CE,
      step: 'CLINICAL_EXEC',
      decision: 'RETURNED',
      at: t('2027-03-11T09:00:00Z'),
    });
    expect(returned).toEqual({
      ok: true,
      status: 'EXCEPTION',
      lock: false,
      unlock: true,
      clearApprovals: true,
      exceptionReason: 'RETURNED',
      approvalsComplete: false,
    });

    // Apply the outcome the way the service does: clear approvals, unlock.
    const cleared: ApprovalRecord[] = [
      { ...approvedByOe, clearedAt: t('2027-03-11T09:00:00Z') },
      {
        step: 'CLINICAL_EXEC',
        decision: 'RETURNED',
        at: t('2027-03-11T09:00:00Z'),
        clearedAt: t('2027-03-11T09:00:00Z'),
      },
    ];
    const afterReturn = {
      status: 'EXCEPTION' as const,
      lockedAt: null,
      exceptionReason: 'RETURNED' as const,
    };
    expect(canNurseEditTimesheet(afterReturn)).toBe(true);

    // A returned timesheet cannot be waved through by the Care Coordinator...
    expect(acceptVarianceException(afterReturn)).toMatchObject({ ok: false });
    // ...the nurse fixes and resubmits, and the chain starts again from nothing.
    expect(submitTimesheet(afterReturn, { varianceMinutes: 0 })).toEqual({
      ok: true,
      from: 'EXCEPTION',
      to: 'SUBMITTED',
      exceptionReason: null,
    });
    expect(approvalProgress(mixed, cleared)).toMatchObject({
      approved: [],
      available: ['CLINICAL_EXEC', 'OPS_EXEC'],
      complete: false,
    });
  });

  it('a rejection is handled like a return', () => {
    const rejected = recordApproval(
      { ...mixed, status: 'IN_REVIEW' },
      { actor: CC, step: 'CLINICAL_EXEC', decision: 'REJECTED', at: t('2027-03-11T09:00:00Z') },
    );
    expect(rejected).toMatchObject({ ok: false }); // CC cannot act on the Clinical Exec step
    const byCe = recordApproval(
      { ...mixed, status: 'IN_REVIEW' },
      { actor: CE, step: 'CLINICAL_EXEC', decision: 'REJECTED', at: t('2027-03-11T09:00:00Z') },
    );
    expect(byCe).toMatchObject({
      ok: true,
      status: 'EXCEPTION',
      clearApprovals: true,
      unlock: true,
    });
  });

  it('BR-9 the Care Coordinator may accept a variance exception', () => {
    expect(
      acceptVarianceException({ status: 'EXCEPTION', lockedAt: null, exceptionReason: 'VARIANCE' }),
    ).toMatchObject({ ok: true, to: 'IN_REVIEW' });
  });

  it('a locked timesheet cannot be resubmitted', () => {
    expect(
      submitTimesheet(
        { status: 'EXCEPTION', lockedAt: t('2027-03-11T08:00:00Z') },
        { varianceMinutes: 0 },
      ),
    ).toMatchObject({ ok: false });
  });

  it('approvals are refused outside Submitted / In review', () => {
    for (const status of ['DRAFT', 'EXCEPTION', 'APPROVED', 'HELD_FOR_DOCUMENTATION'] as const) {
      expect(
        recordApproval(
          { ...mixed, status },
          { actor: CE, step: 'CLINICAL_EXEC', decision: 'APPROVED', at: t('2027-03-11T09:00:00Z') },
        ).ok,
      ).toBe(false);
    }
  });
});

describe('N-5.1 timesheet split', () => {
  it('must add up to the clocked minutes', () => {
    expect(validateTimesheetSplit({ clinicalMinutes: 300, nonClinicalMinutes: 180 }, 480)).toBe(
      null,
    );
    expect(validateTimesheetSplit({ clinicalMinutes: 500, nonClinicalMinutes: 0 }, 480)).toMatch(
      /must equal/,
    );
  });
});
