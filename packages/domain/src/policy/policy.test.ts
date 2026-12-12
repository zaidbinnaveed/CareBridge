import { describe, expect, it } from 'vitest';
import { ROLE_KEYS, type RoleKey } from '../enums.ts';
import {
  ACTIONS,
  authorize,
  can,
  type Action,
  type ActionResources,
  type Actor,
  type ViewLevel,
} from './policy.ts';

// One test per cell of the "Roles, portals and permissions" table, including
// the Billing and Auditor columns the owner defined on 2026-11-27.

const staffActor = (role: RoleKey, id = `staff-${role}`): Actor => ({
  kind: 'staff',
  staffUserId: id,
  roles: [role],
});

const ACTORS = {
  'Clinical Exec': staffActor('CLINICAL_EXEC'),
  'Ops Exec': staffActor('OPS_EXEC'),
  'Care Coord.': staffActor('CARE_COORDINATOR', 'cc-1'),
  'Med. Assistant': staffActor('MEDICAL_ASSISTANT'),
  Billing: staffActor('BILLING'),
  Auditor: staffActor('AUDITOR'),
  Nurse: { kind: 'nurse', nurseId: 'n-1' },
  Family: { kind: 'family', portalAccountId: 'pa-fam', householdId: 'hh-1' },
  Partner: { kind: 'partner', portalAccountId: 'pa-par', partnerId: 'p-1' },
} satisfies Record<string, Actor>;
type ActorName = keyof typeof ACTORS;

/** Resources inside the scope of the scoped actors above. */
const IN_SCOPE: { [A in Action]: ActionResources[A] } = {
  'lead.view': {},
  'lead.work': {},
  'referral.submit': { partnerId: 'p-1' },
  'referral.view': { partnerId: 'p-1' },
  'partner.manage': {},
  'quote.view': { coordinatorId: 'cc-1' },
  'quote.manage': { coordinatorId: 'cc-1' },
  'contract.sign': { householdId: 'hh-1' },
  'config.edit': { moneyAffecting: true },
  // Proposed by somebody else, so any executive may approve.
  'config.approve': { proposedByStaffUserId: 'someone-else' },
  'reconciliation.approve': {},
  'management.view': {},
  'config.view': {},
  'reconciliation.prepare': {},
  'reconciliation.delegate': {},
  'staff.manage': {},
  'timesheet.submit': { nurseId: 'n-1' },
  'timesheet.approve.clinical': {},
  'timesheet.approve.nonClinical': {},
  'timesheet.signoff.final': {},
  'shift.view': { householdId: 'hh-1', coordinatorId: 'cc-1', assignedNurseIds: ['n-1'] },
  'shift.assign': { coordinatorId: 'cc-1' },
  'shift.assign.tierOverride': { coordinatorId: 'cc-1' },
  'nurse.forceHoldOrInactive': {},
  'nurse.status.view': { nurseId: 'n-1' },
  'pay.view': { nurseId: 'n-1' },
  'payout.prepare': {},
  'payout.release': {},
  'pay.rate.set': {},
  'billing.view': { householdId: 'hh-1' },
  'billing.manage': { householdId: 'hh-1' },
  'assessmentRecording.view': {},
  'patient.view': { householdId: 'hh-1', currentNurseIds: ['n-1'], referringPartnerId: 'p-1' },
  'clinicalNote.view': {},
  'auditLog.view': {},
  'nurse.tags.edit': {},
  'nurse.credential.verify': {},
  'timesheet.exception.review': {},
  'geoException.review': { coordinatorId: 'cc-1' },
  'task.view': {},
  'task.work': {},
  'channel.view': { coordinatorId: 'cc-1' },
  'channel.post': { coordinatorId: 'cc-1' },
  'fakeVendor.control': {},
  'job.run': {},
};

/** false = denied; true = allowed; a ViewLevel = allowed at that level; 'DUAL' = needs dual approval. */
type Expect = boolean | ViewLevel | 'DUAL';
const NO = false;
const YES = true;
const RO = 'READ_ONLY';
const none = (overrides: Partial<Record<ActorName, Expect>>): Record<ActorName, Expect> => ({
  'Clinical Exec': NO,
  'Ops Exec': NO,
  'Care Coord.': NO,
  'Med. Assistant': NO,
  Billing: NO,
  Auditor: NO,
  Nurse: NO,
  Family: NO,
  Partner: NO,
  ...overrides,
});

const TABLE: { row: string; action: Action; expect: Record<ActorName, Expect> }[] = [
  { row: 'View organization referrals', action: 'referral.view', expect: none({ Partner: YES }) },
  { row: 'Manage partner access', action: 'partner.manage', expect: none({ 'Ops Exec': YES }) },
  {
    row: 'Create / work Leads and intake (view)',
    action: 'lead.view',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': YES,
      'Med. Assistant': YES,
      Auditor: RO,
    }),
  },
  {
    row: 'Create / work Leads and intake (work)',
    action: 'lead.work',
    expect: none({ 'Care Coord.': YES, 'Med. Assistant': YES }),
  },
  {
    row: 'Create / work Leads and intake (partner submits referral)',
    action: 'referral.submit',
    expect: none({ Partner: YES }),
  },
  {
    row: 'Quote and send contract (view)',
    action: 'quote.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, 'Care Coord.': YES, Auditor: RO }),
  },
  {
    row: 'Quote and send contract (create and send)',
    action: 'quote.manage',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Quote and send contract (family signs)',
    action: 'contract.sign',
    expect: none({ Family: YES }),
  },
  {
    row: 'Edit rate table, bands, calendars (propose; money-affecting needs dual approval)',
    action: 'config.edit',
    expect: none({ 'Clinical Exec': 'DUAL', 'Ops Exec': 'DUAL' }),
  },
  {
    row: 'Edit rate table, bands, calendars (approve another executive’s change)',
    action: 'config.approve',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Management summary',
    action: 'management.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Billing: RO, Auditor: RO }),
  },
  {
    row: 'View administrative configuration',
    action: 'config.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Auditor: RO }),
  },
  {
    row: 'Prepare weekly reconciliation',
    action: 'reconciliation.prepare',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Billing: YES }),
  },
  {
    row: 'Grant backup reconciliation approval',
    action: 'reconciliation.delegate',
    expect: none({ 'Clinical Exec': YES }),
  },
  {
    row: 'Provision and manage staff',
    action: 'staff.manage',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Approve Monday reconciliation',
    action: 'reconciliation.approve',
    expect: none({ 'Clinical Exec': YES }),
  },
  {
    row: 'Approve clinical / non-clinical hours (nurse submits own)',
    action: 'timesheet.submit',
    expect: none({ Nurse: YES }),
  },
  {
    row: 'Approve clinical timesheet hours',
    action: 'timesheet.approve.clinical',
    expect: none({ 'Clinical Exec': YES }),
  },
  {
    row: 'Approve non-clinical hours',
    action: 'timesheet.approve.nonClinical',
    expect: none({ 'Ops Exec': YES }),
  },
  {
    row: 'Approve hours (Care Coordinator final sign-off after)',
    action: 'timesheet.signoff.final',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Assign nurses to shifts (view)',
    action: 'shift.view',
    expect: none({
      'Clinical Exec': 'FULL',
      'Ops Exec': 'FULL',
      'Care Coord.': 'FULL',
      Auditor: RO,
      Nurse: 'OWN',
      Family: 'FIRST_NAME_AND_ROLE',
    }),
  },
  {
    row: 'Assign nurses to shifts (assign)',
    action: 'shift.assign',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Assign nurses to shifts (higher-tier override, owner decision)',
    action: 'shift.assign.tierOverride',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Force Bench Hold / Inactive',
    action: 'nurse.forceHoldOrInactive',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Force Bench Hold / Inactive (see status)',
    action: 'nurse.status.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Auditor: RO, Nurse: 'OWN' }),
  },
  {
    row: 'Contractor pay amounts',
    action: 'pay.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Billing: RO, Auditor: RO, Nurse: 'OWN' }),
  },
  {
    row: 'Payout runs (prepare)',
    action: 'payout.prepare',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Billing: YES }),
  },
  {
    row: 'Payout runs (release)',
    action: 'payout.release',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Contractor pay amounts (set hourly rate)',
    action: 'pay.rate.set',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Family retainer and invoices (view)',
    action: 'billing.view',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': RO,
      Billing: RO,
      Auditor: RO,
      Family: 'OWN_HOUSEHOLD',
    }),
  },
  {
    row: 'Family retainer and invoices (manage)',
    action: 'billing.manage',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Assessment recordings',
    action: 'assessmentRecording.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Patient detail level',
    action: 'patient.view',
    expect: none({
      'Clinical Exec': 'OPERATIONAL_PROFILE',
      'Ops Exec': 'OPERATIONAL_PROFILE',
      'Care Coord.': 'OPERATIONAL_PROFILE',
      'Med. Assistant': 'OPERATIONAL_PROFILE',
      Auditor: 'OPERATIONAL_PROFILE',
      Nurse: 'NURSE_OPERATIONAL',
      Family: 'OWN_HOUSEHOLD',
      Partner: 'MASKED_MILESTONES',
    }),
  },
  { row: 'Clinical note text', action: 'clinicalNote.view', expect: none({}) },
  { row: 'Audit log', action: 'auditLog.view', expect: none({ Auditor: RO }) },
  // Minimal Phase 1 staff surface (master plan "Minimal staff surface needed in Phase 1").
  {
    row: 'Staff: edit nurse zone and language tags',
    action: 'nurse.tags.edit',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Staff: verify credentials and move nurse stages',
    action: 'nurse.credential.verify',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Staff: review a variance Exception (BR-9)',
    action: 'timesheet.exception.review',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Staff: review geolocation exceptions (N-4.5)',
    action: 'geoException.review',
    expect: none({ 'Care Coord.': YES }),
  },
  {
    row: 'Staff: ops tasks',
    action: 'task.view',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': YES,
      'Med. Assistant': YES,
      Auditor: RO,
    }),
  },
  {
    row: 'Staff: work ops tasks',
    action: 'task.work',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': YES,
      'Med. Assistant': YES,
    }),
  },
  {
    row: 'Staff: episode channel (read)',
    action: 'channel.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, 'Care Coord.': YES, Auditor: RO }),
  },
  {
    row: 'Staff: episode channel (post)',
    action: 'channel.post',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, 'Care Coord.': YES }),
  },
  {
    row: 'Staff: run background jobs now',
    action: 'job.run',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Staff: fake vendor controls (Phase 1 only)',
    action: 'fakeVendor.control',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, 'Care Coord.': YES }),
  },
];

describe('Roles, portals and permissions table', () => {
  it('covers every action', () => {
    expect(new Set(TABLE.map((t) => t.action))).toEqual(new Set(ACTIONS));
  });

  for (const { row, action, expect: expected } of TABLE) {
    describe(`row "${row}" [${action}]`, () => {
      for (const [name, want] of Object.entries(expected) as [ActorName, Expect][]) {
        const label = want === false ? 'No' : want === true ? 'Yes' : want;
        it(`${name}: ${label}`, () => {
          const decision = authorize(ACTORS[name], action, IN_SCOPE[action] as never);
          if (want === false) {
            expect(decision.allowed).toBe(false);
            return;
          }
          expect(decision.allowed).toBe(true);
          if (!decision.allowed) return;
          if (want === 'DUAL') expect(decision.conditions).toEqual(['DUAL_APPROVAL']);
          else expect(decision.conditions ?? []).toEqual([]);
          if (typeof want === 'string' && want !== 'DUAL') expect(decision.view).toBe(want);
        });
      }
    });
  }
});

describe('Billing and Auditor (owner decision 2026-11-27)', () => {
  const billing = ACTORS.Billing;
  const auditor = ACTORS.Auditor;

  it('Billing reads invoices, retainers, ledgers and payouts, and prepares payout runs', () => {
    expect(can(billing, 'billing.view', { householdId: 'any' })).toBe(true);
    expect(can(billing, 'pay.view', { nurseId: 'any' })).toBe(true);
    expect(can(billing, 'payout.prepare', {})).toBe(true);
  });

  it('Billing cannot release payouts, approve reconciliation or edit rates', () => {
    expect(can(billing, 'payout.release', {})).toBe(false);
    expect(can(billing, 'reconciliation.approve', {})).toBe(false);
    expect(can(billing, 'config.edit', { moneyAffecting: true })).toBe(false);
    expect(can(billing, 'config.edit', { moneyAffecting: false })).toBe(false);
    expect(can(billing, 'billing.manage', { householdId: 'any' })).toBe(false);
  });

  it('Auditor is read-only: every view it gets is READ_ONLY or the operational profile', () => {
    for (const action of ACTIONS) {
      const d = authorize(auditor, action, IN_SCOPE[action] as never);
      if (d.allowed) expect(['READ_ONLY', 'OPERATIONAL_PROFILE']).toContain(d.view);
    }
  });

  it('Auditor has no write action', () => {
    const writes: Action[] = [
      'lead.work',
      'quote.manage',
      'config.edit',
      'config.approve',
      'reconciliation.approve',
      'timesheet.approve.clinical',
      'timesheet.approve.nonClinical',
      'timesheet.signoff.final',
      'shift.assign',
      'shift.assign.tierOverride',
      'nurse.forceHoldOrInactive',
      'payout.prepare',
      'payout.release',
      'billing.manage',
      'nurse.tags.edit',
      'nurse.credential.verify',
      'timesheet.exception.review',
      'geoException.review',
      'channel.post',
      'fakeVendor.control',
      'task.work',
      'pay.rate.set',
      'job.run',
    ];
    for (const action of writes) {
      expect(can(auditor, action, IN_SCOPE[action] as never), action).toBe(false);
    }
  });
});

describe('dual approval: two different executives (owner decision 2026-11-27)', () => {
  const ce = staffActor('CLINICAL_EXEC', 'ce-1');
  const oe = staffActor('OPS_EXEC', 'oe-1');

  it('a money-affecting change needs dual approval whichever executive proposes it', () => {
    for (const exec of [ce, oe]) {
      expect(authorize(exec, 'config.edit', { moneyAffecting: true })).toEqual({
        allowed: true,
        conditions: ['DUAL_APPROVAL'],
      });
      expect(authorize(exec, 'config.edit', { moneyAffecting: false })).toEqual({ allowed: true });
    }
  });

  it('the other executive approves; nobody approves their own change', () => {
    expect(can(oe, 'config.approve', { proposedByStaffUserId: 'ce-1' })).toBe(true);
    expect(can(ce, 'config.approve', { proposedByStaffUserId: 'oe-1' })).toBe(true);
    expect(authorize(ce, 'config.approve', { proposedByStaffUserId: 'ce-1' })).toEqual({
      allowed: false,
      reason: 'nobody approves their own change',
    });
  });

  it('holding both executive roles does not let someone approve their own change', () => {
    const both: Actor = { kind: 'staff', staffUserId: 'x', roles: ['CLINICAL_EXEC', 'OPS_EXEC'] };
    expect(can(both, 'config.approve', { proposedByStaffUserId: 'x' })).toBe(false);
  });

  it('a second executive of the same role may approve', () => {
    const ce2 = staffActor('CLINICAL_EXEC', 'ce-2');
    expect(can(ce2, 'config.approve', { proposedByStaffUserId: 'ce-1' })).toBe(true);
  });
});

describe('scope checks (records outside the actor’s scope)', () => {
  const cc = ACTORS['Care Coord.'];
  const nurse = ACTORS.Nurse;
  const family = ACTORS.Family;
  const partner = ACTORS.Partner;

  it('Care Coordinator: quotes, contracts and shift assignment only on assigned episodes', () => {
    expect(can(cc, 'quote.manage', { coordinatorId: 'cc-other' })).toBe(false);
    expect(can(cc, 'quote.view', { coordinatorId: null })).toBe(false);
    expect(can(cc, 'shift.assign', { coordinatorId: 'cc-other' })).toBe(false);
    expect(can(cc, 'shift.assign.tierOverride', { coordinatorId: 'cc-other' })).toBe(false);
    expect(
      can(cc, 'shift.view', {
        householdId: 'hh-1',
        coordinatorId: 'cc-other',
        assignedNurseIds: [],
      }),
    ).toBe(false);
  });

  it('Nurse: a nurse cannot read another nurse’s profile, shifts, timesheets or pay', () => {
    expect(can(nurse, 'nurse.status.view', { nurseId: 'n-2' })).toBe(false);
    expect(can(nurse, 'pay.view', { nurseId: 'n-2' })).toBe(false);
    expect(can(nurse, 'timesheet.submit', { nurseId: 'n-2' })).toBe(false);
    expect(
      can(nurse, 'shift.view', {
        householdId: 'hh-1',
        coordinatorId: 'cc-1',
        assignedNurseIds: ['n-2'],
      }),
    ).toBe(false);
  });

  it('Nurse: patient details only while holding a current assignment on that episode', () => {
    expect(
      can(nurse, 'patient.view', {
        householdId: 'hh-1',
        currentNurseIds: [],
        referringPartnerId: null,
      }),
    ).toBe(false);
  });

  it('Family: own household only', () => {
    expect(can(family, 'contract.sign', { householdId: 'hh-2' })).toBe(false);
    expect(can(family, 'billing.view', { householdId: 'hh-2' })).toBe(false);
    expect(
      can(family, 'patient.view', {
        householdId: 'hh-2',
        currentNurseIds: [],
        referringPartnerId: null,
      }),
    ).toBe(false);
    expect(can(family, 'billing.manage', { householdId: 'hh-1' })).toBe(false);
  });

  it('Partner: own organisation’s referrals only, never money or nurse data', () => {
    expect(can(partner, 'referral.submit', { partnerId: 'p-2' })).toBe(false);
    expect(can(partner, 'referral.view', { partnerId: 'p-2' })).toBe(false);
    expect(
      can(partner, 'patient.view', {
        householdId: 'hh-1',
        currentNurseIds: [],
        referringPartnerId: 'p-2',
      }),
    ).toBe(false);
    expect(can(partner, 'billing.view', { householdId: 'hh-1' })).toBe(false);
    expect(can(partner, 'pay.view', { nurseId: 'n-1' })).toBe(false);
  });
});

describe('scope: staff surface actions tied to the assigned coordinator', () => {
  const cc = staffActor('CARE_COORDINATOR', 'cc-1');
  it('a coordinator reviews geolocation exceptions only on episodes they coordinate', () => {
    expect(can(cc, 'geoException.review', { coordinatorId: 'cc-1' })).toBe(true);
    expect(can(cc, 'geoException.review', { coordinatorId: 'cc-2' })).toBe(false);
    expect(can(cc, 'geoException.review', { coordinatorId: null })).toBe(false);
  });
  it('a coordinator reads and posts to channels only on episodes they coordinate', () => {
    expect(can(cc, 'channel.view', { coordinatorId: 'cc-2' })).toBe(false);
    expect(can(cc, 'channel.post', { coordinatorId: 'cc-2' })).toBe(false);
    expect(can(cc, 'channel.post', { coordinatorId: 'cc-1' })).toBe(true);
  });
});

describe('delegation and edge cases', () => {
  it('Ops Exec approves reconciliation only when delegated', () => {
    const delegated: Actor = {
      kind: 'staff',
      staffUserId: 'oe-1',
      roles: ['OPS_EXEC'],
      delegations: ['RECONCILIATION_APPROVAL'],
    };
    expect(can(ACTORS['Ops Exec'], 'reconciliation.approve', {})).toBe(false);
    expect(can(delegated, 'reconciliation.approve', {})).toBe(true);
  });

  it('a staff user with no roles is denied everything', () => {
    const noRoles: Actor = { kind: 'staff', staffUserId: 'x', roles: [] };
    for (const action of ACTIONS) {
      expect(can(noRoles, action, IN_SCOPE[action] as never), action).toBe(false);
    }
  });

  it('clinical note text is denied for every role and portal', () => {
    for (const role of ROLE_KEYS) {
      expect(authorize(staffActor(role), 'clinicalNote.view', {})).toMatchObject({
        allowed: false,
      });
    }
  });

  it('a family never approves timesheets (BR-10)', () => {
    for (const action of [
      'timesheet.approve.clinical',
      'timesheet.approve.nonClinical',
      'timesheet.signoff.final',
    ] as const) {
      expect(can(ACTORS.Family, action, {})).toBe(false);
    }
  });
});
