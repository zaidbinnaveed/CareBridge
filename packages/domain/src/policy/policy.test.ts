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

// One test per cell of the master plan's "Roles, portals and permissions"
// table (plus Billing and Auditor, which the table does not grant anything).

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

/** Resources that are inside the scope of the scoped actors above. */
const IN_SCOPE: { [A in Action]: ActionResources[A] } = {
  'lead.view': {},
  'lead.work': {},
  'referral.submit': { partnerId: 'p-1' },
  'quote.view': { coordinatorId: 'cc-1' },
  'quote.manage': { coordinatorId: 'cc-1' },
  'contract.sign': { householdId: 'hh-1' },
  'config.edit': { moneyAffecting: true },
  'reconciliation.approve': {},
  'timesheet.submit': { nurseId: 'n-1' },
  'timesheet.approve.clinical': {},
  'timesheet.approve.nonClinical': {},
  'timesheet.signoff.final': {},
  'shift.view': { householdId: 'hh-1', coordinatorId: 'cc-1', assignedNurseIds: ['n-1'] },
  'shift.assign': { coordinatorId: 'cc-1' },
  'nurse.forceHoldOrInactive': {},
  'nurse.status.view': { nurseId: 'n-1' },
  'pay.view': { nurseId: 'n-1' },
  'billing.view': { householdId: 'hh-1' },
  'billing.manage': { householdId: 'hh-1' },
  'assessmentRecording.view': {},
  'patient.view': { householdId: 'hh-1', currentNurseIds: ['n-1'], referringPartnerId: 'p-1' },
  'clinicalNote.view': {},
};

/** false = denied; true = allowed; a ViewLevel = allowed at that level; 'DUAL' = needs dual approval. */
type Expect = boolean | ViewLevel | 'DUAL';
const NO = false;
const YES = true;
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
  {
    row: 'Create / work Leads and intake (view)',
    action: 'lead.view',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': YES,
      'Med. Assistant': YES,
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
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, 'Care Coord.': YES }),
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
    row: 'Edit rate table, bands, calendars',
    action: 'config.edit',
    expect: none({ 'Clinical Exec': 'DUAL', 'Ops Exec': YES }),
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
    row: 'Force Bench Hold / Inactive',
    action: 'nurse.forceHoldOrInactive',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES }),
  },
  {
    row: 'Force Bench Hold / Inactive (see status)',
    action: 'nurse.status.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Nurse: 'OWN' }),
  },
  {
    row: 'Contractor pay amounts',
    action: 'pay.view',
    expect: none({ 'Clinical Exec': YES, 'Ops Exec': YES, Nurse: 'OWN' }),
  },
  {
    row: 'Family retainer and invoices (view)',
    action: 'billing.view',
    expect: none({
      'Clinical Exec': YES,
      'Ops Exec': YES,
      'Care Coord.': 'READ_ONLY',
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
      Nurse: 'NURSE_OPERATIONAL',
      Family: 'OWN_HOUSEHOLD',
      Partner: 'MASKED_MILESTONES',
    }),
  },
  { row: 'Clinical note text', action: 'clinicalNote.view', expect: none({}) },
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

describe('scope checks (records outside the actor’s scope)', () => {
  const cc = ACTORS['Care Coord.'];
  const nurse = ACTORS.Nurse;
  const family = ACTORS.Family;
  const partner = ACTORS.Partner;

  it('Care Coordinator: quotes, contracts and shift assignment only on assigned episodes', () => {
    expect(can(cc, 'quote.manage', { coordinatorId: 'cc-other' })).toBe(false);
    expect(can(cc, 'quote.view', { coordinatorId: null })).toBe(false);
    expect(can(cc, 'shift.assign', { coordinatorId: 'cc-other' })).toBe(false);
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
    expect(
      can(partner, 'patient.view', {
        householdId: 'hh-1',
        currentNurseIds: [],
        referringPartnerId: 'p-2',
      }),
    ).toBe(false);
    expect(
      can(partner, 'patient.view', {
        householdId: 'hh-1',
        currentNurseIds: [],
        referringPartnerId: null,
      }),
    ).toBe(false);
    expect(can(partner, 'billing.view', { householdId: 'hh-1' })).toBe(false);
    expect(can(partner, 'pay.view', { nurseId: 'n-1' })).toBe(false);
  });
});

describe('conditions and delegation', () => {
  it('Clinical Exec edits non-money config without dual approval', () => {
    expect(authorize(ACTORS['Clinical Exec'], 'config.edit', { moneyAffecting: false })).toEqual({
      allowed: true,
    });
  });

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

  it('a staff user with several roles gets the most permissive grant', () => {
    const both: Actor = { kind: 'staff', staffUserId: 'x', roles: ['CLINICAL_EXEC', 'OPS_EXEC'] };
    expect(authorize(both, 'config.edit', { moneyAffecting: true })).toEqual({ allowed: true });
    expect(can(both, 'timesheet.approve.clinical', {})).toBe(true);
    expect(can(both, 'timesheet.approve.nonClinical', {})).toBe(true);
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
