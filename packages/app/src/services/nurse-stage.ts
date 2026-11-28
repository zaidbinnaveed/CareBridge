/**
 * Nurse stage engine: applies events through the domain's stage machine and
 * gates (BR-1, BR-2, BR-5), records hold details, and carries out BR-4 (a
 * hold mid-episode lets the current shift finish, releases future
 * assignments and creates re-staffing Tasks). Also BR-3's credential-impact
 * Task when an expiry causes the hold.
 */
import {
  benchHoldImpact,
  benchHoldSourceFor,
  liftExecutiveHoldGate,
  transitionNurse,
  type CredentialType,
  type NurseEvent,
  type NurseEventInput,
  type NurseStage,
} from '@carebridge/domain';
import { audit } from '../audit.ts';
import type { ServiceContext } from '../context.ts';
import { BlockedError } from '../errors.ts';
import type { NurseProfileRow } from '../records.ts';
import { getNurseOrThrow, loadNurseFacts } from './support.ts';
import { createTask } from './tasks.ts';

const stageSnapshot = (n: NurseProfileRow) => ({
  stage: n.stage,
  benchHoldSource: n.benchHoldSource,
  benchHoldReason: n.benchHoldReason,
  benchHoldStartedAt: n.benchHoldStartedAt,
  benchHoldLiftReason: n.benchHoldLiftReason,
  benchHoldLiftRequires: n.benchHoldLiftRequires,
  reactivatedAt: n.reactivatedAt,
});

const DEFAULT_REASON: Partial<Record<NurseEvent, string>> = {
  CREDENTIAL_EXPIRED: 'A credential expired; full re-credentialing is required',
};

/** Applies one event or throws BlockedError with the gate's reasons. */
export async function applyNurseEvent(
  ctx: ServiceContext,
  nurseId: string,
  event: NurseEvent,
  input: NurseEventInput = {},
): Promise<NurseProfileRow> {
  const nurse = await getNurseOrThrow(ctx, nurseId);
  const facts = await loadNurseFacts(ctx, nurse);
  const result = transitionNurse(facts, event, input);
  if (!result.ok) throw new BlockedError(result.reason, { event, from: nurse.stage });

  const now = ctx.now();
  const to: NurseStage = result.to;
  const holdSource = benchHoldSourceFor(event);
  const leavingHold = nurse.stage === 'BENCH_HOLD' && to !== 'BENCH_HOLD';
  const patch: { -readonly [K in keyof NurseProfileRow]?: NurseProfileRow[K] } = {
    stage: to,
    stageChangedAt: now,
  };
  if (to === 'BENCH_HOLD' && holdSource) {
    Object.assign(patch, {
      benchHoldSource: holdSource,
      benchHoldStartedAt: now,
      benchHoldReason: input.reason ?? DEFAULT_REASON[event] ?? null,
      benchHoldLiftReason: null,
      benchHoldLiftRequires: [],
    });
  }
  if (to === 'INACTIVE') {
    Object.assign(patch, { benchHoldReason: input.reason ?? null, benchHoldLiftReason: null });
  }
  if (leavingHold || event === 'EXEC_REACTIVATE') {
    Object.assign(patch, {
      benchHoldSource: null,
      benchHoldStartedAt: null,
      benchHoldReason: null,
      benchHoldLiftReason: null,
      benchHoldLiftRequires: [],
    });
  }
  if (event === 'EXEC_REACTIVATE') patch.reactivatedAt = now;

  const updated = await ctx.repos.nurses.update(nurse.id, patch);
  await audit(ctx, {
    action: `nurse.stage.${event}`,
    entityType: 'NurseProfile',
    entityId: nurse.id,
    before: stageSnapshot(nurse),
    after: { ...stageSnapshot(updated), reason: input.reason ?? null },
  });

  if (to === 'BENCH_HOLD' || to === 'INACTIVE') await releaseFutureAssignments(ctx, updated);
  if (event === 'CREDENTIAL_EXPIRED') {
    await createTask(ctx, {
      type: 'CREDENTIAL_IMPACT',
      title: `Credential expired: ${updated.displayName} moved to Bench Hold`,
      description:
        'Full re-credentialing is required: all four credentials must be re-verified (BR-5).',
      nurseId: updated.id,
      ownerId: null,
    });
  }
  return updated;
}

/** BR-4: keep the shift in progress, release future ones, ask coordinators to re-staff. */
async function releaseFutureAssignments(ctx: ServiceContext, nurse: NurseProfileRow) {
  const assignments = (await ctx.repos.assignments.listByNurse(nurse.id)).filter(
    (a) => a.status === 'ASSIGNED',
  );
  if (assignments.length === 0) return;
  const shifts = await ctx.repos.shifts.listByIds(assignments.map((a) => a.shiftId));
  const byId = new Map(shifts.map((s) => [s.id, s]));
  const impact = benchHoldImpact(
    assignments.flatMap((a) => {
      const s = byId.get(a.shiftId);
      return s
        ? [
            {
              assignmentId: a.id,
              episodeId: s.episodeId,
              startsAt: s.startsAt,
              endsAt: s.endsAt,
              status: a.status,
            },
          ]
        : [];
    }),
    ctx.now(),
  );
  const reason = `Nurse moved to ${nurse.stage === 'INACTIVE' ? 'Inactive' : 'Bench Hold'}`;
  for (const id of impact.releaseAssignmentIds) {
    const before = assignments.find((a) => a.id === id);
    const after = await ctx.repos.assignments.update(id, {
      status: 'RELEASED',
      releasedAt: ctx.now(),
      releaseReason: reason,
    });
    await audit(ctx, {
      action: 'shift.assignment.released',
      entityType: 'ShiftAssignment',
      entityId: id,
      before: { status: before?.status },
      after: { status: after.status, releaseReason: reason },
    });
  }
  for (const episodeId of impact.restaffEpisodeIds) {
    const view = await ctx.repos.episodes.get(episodeId);
    const released = impact.releaseAssignmentIds
      .map((id) => assignments.find((a) => a.id === id))
      .filter((a) => a && byId.get(a.shiftId)?.episodeId === episodeId);
    await createTask(ctx, {
      type: 'RESTAFFING',
      title: `Re-staff ${released.length} shift(s) on ${view?.episode.episodeCode ?? 'episode'}`,
      description: `${nurse.displayName} is no longer assignable (${reason}). Future shifts were released (BR-4).`,
      episodeId,
      nurseId: nurse.id,
      ownerId: view?.episode.coordinatorId ?? null,
    });
  }
}

/**
 * Fires the automatic stage moves whose gates are now met: documents
 * uploaded, credentials verified, agreements signed, re-credentialing after
 * an expiry hold, or a pending executive lift whose re-verifications are done.
 */
export async function tryAutoAdvance(ctx: ServiceContext, nurseId: string): Promise<NurseStage> {
  for (let i = 0; i < 5; i++) {
    const nurse = await getNurseOrThrow(ctx, nurseId);
    const candidate = autoEvent(nurse);
    if (!candidate) return nurse.stage;
    const facts = await loadNurseFacts(ctx, nurse);
    if (!transitionNurse(facts, candidate.event, candidate.input).ok) return nurse.stage;
    await applyNurseEvent(ctx, nurseId, candidate.event, candidate.input);
  }
  return (await getNurseOrThrow(ctx, nurseId)).stage;
}

function autoEvent(n: NurseProfileRow): { event: NurseEvent; input: NurseEventInput } | null {
  switch (n.stage) {
    case 'APPLIED':
      return { event: 'DOCUMENTS_UPLOADED', input: {} };
    case 'CREDENTIALING':
      return { event: 'CREDENTIALS_VERIFIED', input: {} };
    case 'CONTRACT_SENT':
      return { event: 'AGREEMENTS_SIGNED', input: {} };
    case 'BENCH_HOLD':
      if (n.benchHoldSource === 'CREDENTIAL_EXPIRY') return { event: 'RECREDENTIALED', input: {} };
      if (n.benchHoldSource === 'EXECUTIVE' && n.benchHoldLiftReason) {
        return {
          event: 'EXEC_LIFT_HOLD',
          input: { reason: n.benchHoldLiftReason, reverify: n.benchHoldLiftRequires },
        };
      }
      return null;
    default:
      return null;
  }
}

/**
 * Executive lift of an executive hold. When the only thing missing is the
 * re-verification the executive asked for, the lift is recorded as pending
 * and completes automatically once those credentials are re-verified.
 */
export async function liftExecutiveHold(
  ctx: ServiceContext,
  nurseId: string,
  reason: string,
  reverify: readonly CredentialType[],
): Promise<{ lifted: boolean; pending: string[] }> {
  const nurse = await getNurseOrThrow(ctx, nurseId);
  const facts = await loadNurseFacts(ctx, nurse);
  const base = liftExecutiveHoldGate(facts, { reason, reverify: [] });
  if (base.length > 0) throw new BlockedError(`EXEC_LIFT_HOLD blocked: ${base.join('; ')}`);
  const full = liftExecutiveHoldGate(facts, { reason, reverify });
  if (full.length === 0) {
    await applyNurseEvent(ctx, nurseId, 'EXEC_LIFT_HOLD', { reason, reverify });
    return { lifted: true, pending: [] };
  }
  const updated = await ctx.repos.nurses.update(nurseId, {
    benchHoldLiftReason: reason,
    benchHoldLiftRequires: [...reverify],
  });
  await audit(ctx, {
    action: 'nurse.hold.liftPending',
    entityType: 'NurseProfile',
    entityId: nurseId,
    before: stageSnapshot(nurse),
    after: stageSnapshot(updated),
  });
  return { lifted: false, pending: full };
}
