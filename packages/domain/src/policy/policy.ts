/**
 * Permission policy (master plan, "Roles, portals and permissions", extended
 * with the owner's decisions for Billing and Auditor, 2026-11-27).
 *
 * Every request is checked twice: by ROLE (what kind of action) and by SCOPE
 * (which records). External users are always scoped to their own records.
 * API handlers call `can` / `authorize`; nothing else decides permissions.
 *
 * Deny by default: an action or role not granted below is refused.
 *   BILLING: reads invoices, retainers, ledgers and payouts; prepares payout
 *            runs but cannot release them, approve reconciliation or edit rates.
 *   AUDITOR: read-only on all operational data plus the audit log; no writes.
 * Dual approval: a money-affecting config change needs two DIFFERENT
 * executives, one proposing and the other approving.
 */
import type { RoleKey } from '../enums.ts';

// ---------------------------------------------------------------------------
// Actors
// ---------------------------------------------------------------------------

/** Explicit, time-boxed grants an executive can give another staff user. */
export type StaffDelegation = 'RECONCILIATION_APPROVAL';

export type Actor =
  | {
      readonly kind: 'staff';
      readonly staffUserId: string;
      readonly roles: readonly RoleKey[];
      readonly delegations?: readonly StaffDelegation[];
    }
  | { readonly kind: 'nurse'; readonly nurseId: string }
  | { readonly kind: 'family'; readonly portalAccountId: string; readonly householdId: string }
  | { readonly kind: 'partner'; readonly portalAccountId: string; readonly partnerId: string };

export type StaffActor = Extract<Actor, { kind: 'staff' }>;

// ---------------------------------------------------------------------------
// Actions and the resource facts each one is checked against
// ---------------------------------------------------------------------------

export interface ActionResources {
  /** Row "Create / work Leads and intake". */
  'lead.view': Record<string, never>;
  'lead.work': Record<string, never>;
  'referral.submit': { readonly partnerId: string };
  'referral.view': { readonly partnerId: string };
  'partner.manage': Record<string, never>;
  /** Row "Quote and send contract". */
  'quote.view': { readonly coordinatorId: string | null };
  'quote.manage': { readonly coordinatorId: string | null };
  'contract.sign': { readonly householdId: string };
  /** Row "Edit rate table, bands, calendars": propose a change... */
  'config.edit': { readonly moneyAffecting: boolean };
  /** ...and approve someone else's money-affecting change (dual approval). */
  'config.approve': { readonly proposedByStaffUserId: string };
  /** Row "Approve Monday reconciliation". */
  'reconciliation.approve': Record<string, never>;
  'management.view': Record<string, never>;
  'config.view': Record<string, never>;
  'reconciliation.prepare': Record<string, never>;
  'reconciliation.delegate': Record<string, never>;
  'staff.manage': Record<string, never>;
  /** Rows "Approve clinical / non-clinical timesheet hours". */
  'timesheet.submit': { readonly nurseId: string };
  'timesheet.approve.clinical': Record<string, never>;
  'timesheet.approve.nonClinical': Record<string, never>;
  'timesheet.signoff.final': Record<string, never>;
  /** Row "Assign nurses to shifts". */
  'shift.view': {
    readonly householdId: string;
    readonly coordinatorId: string | null;
    readonly assignedNurseIds: readonly string[];
  };
  'shift.assign': { readonly coordinatorId: string | null };
  /** Assign a HIGHER-tier nurse than the shift needs, with a recorded reason (owner decision). */
  'shift.assign.tierOverride': { readonly coordinatorId: string | null };
  /** Row "Force Bench Hold / Inactive" (also lifting a hold and reactivating). */
  'nurse.forceHoldOrInactive': Record<string, never>;
  'nurse.status.view': { readonly nurseId: string };
  /** Row "Contractor pay amounts". */
  'pay.view': { readonly nurseId: string };
  /** Payout runs: Billing prepares, executives release. */
  'payout.prepare': Record<string, never>;
  'payout.release': Record<string, never>;
  /** Set a contractor's hourly rate (row "Contractor pay amounts": CE / OE "Yes"). */
  'pay.rate.set': Record<string, never>;
  /** Row "Family retainer and invoices" (includes the retainer ledger). */
  'billing.view': { readonly householdId: string };
  'billing.manage': { readonly householdId: string };
  /** Row "Assessment recordings". */
  'assessmentRecording.view': Record<string, never>;
  /** Row "Patient detail level". */
  'patient.view': {
    readonly householdId: string;
    /** Nurses holding a current assignment on this patient's episode. */
    readonly currentNurseIds: readonly string[];
    readonly referringPartnerId: string | null;
  };
  /** Row "Clinical note text": never, for anyone. */
  'clinicalNote.view': Record<string, never>;
  /** The audit log itself. */
  'auditLog.view': Record<string, never>;

  // --- Minimal Phase 1 staff surface (not rows of the plan's table; see open questions) ---
  /** Verify or reject credentials and tax forms, and move a nurse through onboarding stages. */
  'nurse.tags.edit': Record<string, never>;
  'nurse.credential.verify': Record<string, never>;
  /** BR-9: review a variance Exception (accept it as is). */
  'timesheet.exception.review': Record<string, never>;
  /** N-4.5: review a geolocation exception on an episode the coordinator owns. */
  'geoException.review': { readonly coordinatorId: string | null };
  /** Ops tasks (handoff, credential impact, geo exception, re-staffing...). */
  'task.view': Record<string, never>;
  'task.work': Record<string, never>;
  /** Staff side of an episode team channel. */
  'channel.view': { readonly coordinatorId: string | null };
  'channel.post': { readonly coordinatorId: string | null };
  /** Phase 1 only: flip the fake vendors' states (never exists with real vendors). */
  'fakeVendor.control': Record<string, never>;
  /** See background job runs and trigger one now. */
  'job.run': Record<string, never>;
}

export type Action = keyof ActionResources;
export const ACTIONS = [
  'lead.view',
  'lead.work',
  'referral.submit',
  'referral.view',
  'partner.manage',
  'quote.view',
  'quote.manage',
  'contract.sign',
  'config.edit',
  'config.approve',
  'reconciliation.approve',
  'management.view',
  'config.view',
  'reconciliation.prepare',
  'reconciliation.delegate',
  'staff.manage',
  'timesheet.submit',
  'timesheet.approve.clinical',
  'timesheet.approve.nonClinical',
  'timesheet.signoff.final',
  'shift.view',
  'shift.assign',
  'shift.assign.tierOverride',
  'nurse.forceHoldOrInactive',
  'nurse.status.view',
  'pay.view',
  'payout.prepare',
  'payout.release',
  'pay.rate.set',
  'billing.view',
  'billing.manage',
  'assessmentRecording.view',
  'patient.view',
  'clinicalNote.view',
  'auditLog.view',
  'nurse.tags.edit',
  'nurse.credential.verify',
  'timesheet.exception.review',
  'geoException.review',
  'task.view',
  'task.work',
  'channel.view',
  'channel.post',
  'fakeVendor.control',
  'job.run',
] as const satisfies readonly Action[];

/** How much of a record the actor may see, where the table distinguishes levels. */
export type ViewLevel =
  | 'OPERATIONAL_PROFILE'
  | 'NURSE_OPERATIONAL'
  | 'OWN_HOUSEHOLD'
  | 'MASKED_MILESTONES'
  | 'FULL'
  | 'OWN'
  | 'FIRST_NAME_AND_ROLE'
  | 'READ_ONLY';

/** Extra requirements attached to an allowed decision. */
export type Condition = 'DUAL_APPROVAL';

export type Decision =
  | {
      readonly allowed: true;
      readonly view?: ViewLevel;
      readonly conditions?: readonly Condition[];
    }
  | { readonly allowed: false; readonly reason: string };

// ---------------------------------------------------------------------------
// Rule helpers
// ---------------------------------------------------------------------------

const allow = (view?: ViewLevel, conditions?: readonly Condition[]): Decision => ({
  allowed: true,
  ...(view ? { view } : {}),
  ...(conditions && conditions.length > 0 ? { conditions } : {}),
});
const deny = (reason: string): Decision => ({ allowed: false, reason });
const DENY_ROLE = deny('role not permitted');
const DENY_SCOPE = deny('outside the actor’s scope');

type StaffGrant<R> = (actor: StaffActor, resource: R) => Decision;

/**
 * Staff decision: evaluates each of the actor's roles and returns the most
 * permissive result (an allowed decision with the fewest conditions wins).
 */
function staff<R>(
  actor: Actor,
  resource: R,
  grants: Partial<Record<RoleKey, StaffGrant<R>>>,
): Decision {
  if (actor.kind !== 'staff') return DENY_ROLE;
  let best: Decision = DENY_ROLE;
  for (const role of actor.roles) {
    const grant = grants[role];
    if (!grant) continue;
    const decision = grant(actor, resource);
    if (!decision.allowed) {
      if (!best.allowed && best === DENY_ROLE) best = decision;
      continue;
    }
    if (!best.allowed || (decision.conditions?.length ?? 0) < (best.conditions?.length ?? 0)) {
      best = decision;
    }
  }
  return best;
}

const always = (view?: ViewLevel) => (): Decision => allow(view);
const ifAssignedCoordinator =
  (view?: ViewLevel) =>
  (actor: StaffActor, r: { coordinatorId: string | null }): Decision =>
    r.coordinatorId === actor.staffUserId ? allow(view) : deny('not the assigned care coordinator');

/** Executives may propose config changes; money-affecting ones need a second executive. */
const proposeConfig = (_actor: StaffActor, r: { moneyAffecting: boolean }): Decision =>
  allow(undefined, r.moneyAffecting ? ['DUAL_APPROVAL'] : []);
/** The approving executive must differ from the proposer. */
const approveConfig = (actor: StaffActor, r: { proposedByStaffUserId: string }): Decision =>
  actor.staffUserId === r.proposedByStaffUserId
    ? deny('nobody approves their own change')
    : allow();

// ---------------------------------------------------------------------------
// The permission table, one entry per action
// ---------------------------------------------------------------------------

type Rules = { [A in Action]: (actor: Actor, resource: ActionResources[A]) => Decision };

const RULES: Rules = {
  // Create / work Leads and intake: CE View | OE View | CC Yes | MA Yes | Auditor View |
  // Partner submit referral
  'lead.view': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: always(),
      MEDICAL_ASSISTANT: always(),
      AUDITOR: always('READ_ONLY'),
    }),
  'lead.work': (a, r) => staff(a, r, { CARE_COORDINATOR: always(), MEDICAL_ASSISTANT: always() }),
  'referral.submit': (a, r) =>
    a.kind === 'partner' ? (a.partnerId === r.partnerId ? allow() : DENY_SCOPE) : DENY_ROLE,

  'referral.view': (a, r) =>
    a.kind === 'partner' ? (a.partnerId === r.partnerId ? allow() : DENY_SCOPE) : DENY_ROLE,
  'partner.manage': (a, r) => staff(a, r, { OPS_EXEC: always() }),

  // Quote and send contract: CE View | OE View | CC Yes (assigned) | Auditor View | Family Sign
  'quote.view': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: ifAssignedCoordinator(),
      AUDITOR: always('READ_ONLY'),
    }),
  'quote.manage': (a, r) => staff(a, r, { CARE_COORDINATOR: ifAssignedCoordinator() }),
  'contract.sign': (a, r) =>
    a.kind === 'family' ? (a.householdId === r.householdId ? allow() : DENY_SCOPE) : DENY_ROLE,

  // Edit rate table, bands, calendars: CE Yes | OE Yes; money-affecting changes need a
  // second, different executive to approve (dual approval).
  'config.edit': (a, r) => staff(a, r, { CLINICAL_EXEC: proposeConfig, OPS_EXEC: proposeConfig }),
  'config.approve': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: approveConfig, OPS_EXEC: approveConfig }),

  'management.view': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      BILLING: always('READ_ONLY'),
      AUDITOR: always('READ_ONLY'),
    }),
  'config.view': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always(), AUDITOR: always('READ_ONLY') }),
  'reconciliation.prepare': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always(), BILLING: always() }),
  'reconciliation.delegate': (a, r) => staff(a, r, { CLINICAL_EXEC: always() }),
  'staff.manage': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),

  // Approve Monday reconciliation: CE Yes | OE backup only when delegated
  'reconciliation.approve': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: (actor) =>
        actor.delegations?.includes('RECONCILIATION_APPROVAL')
          ? allow()
          : deny('Ops Exec approves reconciliation only when delegated'),
    }),

  // Approve clinical hours: CE Yes | CC final sign-off after | Nurse submit own
  // Approve non-clinical hours: OE Yes | CC final sign-off after | Nurse submit own
  'timesheet.submit': (a, r) =>
    a.kind === 'nurse' ? (a.nurseId === r.nurseId ? allow() : DENY_SCOPE) : DENY_ROLE,
  'timesheet.approve.clinical': (a, r) => staff(a, r, { CLINICAL_EXEC: always() }),
  'timesheet.approve.nonClinical': (a, r) => staff(a, r, { OPS_EXEC: always() }),
  'timesheet.signoff.final': (a, r) => staff(a, r, { CARE_COORDINATOR: always() }),

  // Assign nurses to shifts: CE View | OE View | CC Yes (assigned episodes) | Auditor View |
  // Nurse view own | Family view first name + role
  'shift.view': (a, r) => {
    if (a.kind === 'nurse') {
      return r.assignedNurseIds.includes(a.nurseId) ? allow('OWN') : DENY_SCOPE;
    }
    if (a.kind === 'family') {
      return a.householdId === r.householdId ? allow('FIRST_NAME_AND_ROLE') : DENY_SCOPE;
    }
    return staff(a, r, {
      CLINICAL_EXEC: always('FULL'),
      OPS_EXEC: always('FULL'),
      CARE_COORDINATOR: ifAssignedCoordinator('FULL'),
      AUDITOR: always('READ_ONLY'),
    });
  },
  'shift.assign': (a, r) => staff(a, r, { CARE_COORDINATOR: ifAssignedCoordinator() }),
  // Owner decision 2026-11-28: only the Care Coordinator, only on assigned episodes.
  'shift.assign.tierOverride': (a, r) => staff(a, r, { CARE_COORDINATOR: ifAssignedCoordinator() }),

  // Force Bench Hold / Inactive: CE Yes | OE Yes | Auditor view status | Nurse see own status
  'nurse.forceHoldOrInactive': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),
  'nurse.status.view': (a, r) => {
    if (a.kind === 'nurse') return a.nurseId === r.nurseId ? allow('OWN') : DENY_SCOPE;
    return staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      AUDITOR: always('READ_ONLY'),
    });
  },

  // Contractor pay amounts: CE Yes | OE Yes | Billing read | Auditor read | Nurse own only
  'pay.view': (a, r) => {
    if (a.kind === 'nurse') return a.nurseId === r.nurseId ? allow('OWN') : DENY_SCOPE;
    return staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      BILLING: always('READ_ONLY'),
      AUDITOR: always('READ_ONLY'),
    });
  },
  // Payout runs: Billing prepares (cannot release); executives prepare and release.
  'payout.prepare': (a, r) =>
    staff(a, r, { BILLING: always(), CLINICAL_EXEC: always(), OPS_EXEC: always() }),
  'payout.release': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),
  'pay.rate.set': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),

  // Family retainer and invoices: CE Yes | OE Yes | CC read only | Billing read | Auditor read |
  // Family own household
  'billing.view': (a, r) => {
    if (a.kind === 'family') {
      return a.householdId === r.householdId ? allow('OWN_HOUSEHOLD') : DENY_SCOPE;
    }
    return staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: always('READ_ONLY'),
      BILLING: always('READ_ONLY'),
      AUDITOR: always('READ_ONLY'),
    });
  },
  'billing.manage': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),

  // Assessment recordings: CE Yes | OE Yes
  'assessmentRecording.view': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),

  // Patient detail level: staff operational profile + flags | nurse display name/working ID,
  // address, operational instructions | family own household | partner initials + milestones
  'patient.view': (a, r) => {
    switch (a.kind) {
      case 'nurse':
        return r.currentNurseIds.includes(a.nurseId) ? allow('NURSE_OPERATIONAL') : DENY_SCOPE;
      case 'family':
        return a.householdId === r.householdId ? allow('OWN_HOUSEHOLD') : DENY_SCOPE;
      case 'partner':
        return r.referringPartnerId !== null && a.partnerId === r.referringPartnerId
          ? allow('MASKED_MILESTONES')
          : DENY_SCOPE;
      case 'staff':
        return staff(a, r, {
          CLINICAL_EXEC: always('OPERATIONAL_PROFILE'),
          OPS_EXEC: always('OPERATIONAL_PROFILE'),
          CARE_COORDINATOR: always('OPERATIONAL_PROFILE'),
          MEDICAL_ASSISTANT: always('OPERATIONAL_PROFILE'),
          AUDITOR: always('OPERATIONAL_PROFILE'),
        });
    }
  },

  // Clinical note text: never (it stays in the clinical record system).
  'clinicalNote.view': () => deny('clinical note text never leaves the clinical record system'),

  // Audit log: Auditor.
  'auditLog.view': (a, r) => staff(a, r, { AUDITOR: always('READ_ONLY') }),

  // --- Minimal Phase 1 staff surface ------------------------------------------------
  // Credential verification sits with the executives who also force holds (open question:
  // should Care Coordinators or Medical Assistants verify documents too?).
  'nurse.tags.edit': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),
  'nurse.credential.verify': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),
  // BR-9: "sends the timesheet to Exception for Care Coordinator review".
  'timesheet.exception.review': (a, r) => staff(a, r, { CARE_COORDINATOR: always() }),
  // N-4.5: the exception "creates a Task for the Care Coordinator" (of that episode).
  'geoException.review': (a, r) => staff(a, r, { CARE_COORDINATOR: ifAssignedCoordinator() }),
  'task.view': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: always(),
      MEDICAL_ASSISTANT: always(),
      AUDITOR: always('READ_ONLY'),
    }),
  'task.work': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: always(),
      MEDICAL_ASSISTANT: always(),
    }),
  'channel.view': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: ifAssignedCoordinator(),
      AUDITOR: always('READ_ONLY'),
    }),
  'channel.post': (a, r) =>
    staff(a, r, {
      CLINICAL_EXEC: always(),
      OPS_EXEC: always(),
      CARE_COORDINATOR: ifAssignedCoordinator(),
    }),
  'fakeVendor.control': (a, r) =>
    staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always(), CARE_COORDINATOR: always() }),
  'job.run': (a, r) => staff(a, r, { CLINICAL_EXEC: always(), OPS_EXEC: always() }),
};

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function authorize<A extends Action>(
  actor: Actor,
  action: A,
  resource: ActionResources[A],
): Decision {
  const rule = RULES[action] as ((a: Actor, r: ActionResources[A]) => Decision) | undefined;
  if (!rule) return deny(`unknown action ${String(action)}`);
  return rule(actor, resource);
}

export function can<A extends Action>(
  actor: Actor,
  action: A,
  resource: ActionResources[A],
): boolean {
  return authorize(actor, action, resource).allowed;
}
