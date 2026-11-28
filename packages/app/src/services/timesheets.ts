/**
 * Timesheets: N-5.1 to N-5.4, BR-9 (variance -> Exception), BR-10 (Clinical
 * Exec / Ops Exec approval, then Care Coordinator final sign-off), BR-11
 * (Held for documentation until the clinical record system reports
 * documentation complete). The rules are the domain's; this file only loads
 * facts, applies the outcomes and audits them.
 */
import {
  acceptVarianceException,
  approvalProgress,
  canNurseEditTimesheet,
  clockVarianceMinutes,
  minutesBetween,
  onDocumentationComplete,
  prefillTimesheetMinutes,
  recordApproval,
  submitTimesheet,
  toNurseTimesheetDto,
  validateTimesheetSplit,
  type ApprovalStep,
  type NurseTimesheetDto,
} from '@carebridge/domain';
import type { ApprovalDecisionInput, UpdateTimesheetInput } from '@carebridge/domain/schemas';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError } from '../errors.ts';
import type { ShiftRow, TimesheetRow } from '../records.ts';
import { recomputePayoutHoldsForNurse } from './payouts.ts';
import { closeTask, createTask } from './tasks.ts';
import { requireCan, requireNurse, requireStaff } from './support.ts';

const snapshot = (t: TimesheetRow) => ({
  status: t.status,
  clinicalMinutes: t.clinicalMinutes,
  nonClinicalMinutes: t.nonClinicalMinutes,
  surchargeTags: t.surchargeTags,
  exceptionReason: t.exceptionReason,
  lockedAt: t.lockedAt,
});

async function clockedTimes(ctx: ServiceContext, shift: ShiftRow, nurseId: string) {
  const events = (await ctx.repos.clock.listEvents(shift.id)).filter(
    (e) => e.nurseId === nurseId && e.accepted,
  );
  const clockIn = events.find((e) => e.kind === 'IN')?.at;
  const clockOut = events.find((e) => e.kind === 'OUT')?.at;
  return clockIn && clockOut ? { clockIn, clockOut } : null;
}

async function nurseDto(ctx: ServiceContext, t: TimesheetRow): Promise<NurseTimesheetDto> {
  return toNurseTimesheetDto({ ...t, approvals: await ctx.repos.timesheets.listApprovals(t.id) });
}

async function ownTimesheet(ctx: ServiceContext, id: string) {
  const nurse = await requireNurse(ctx);
  const t = await ctx.repos.timesheets.get(id);
  // Not found (not forbidden) for another nurse's timesheet: nothing to enumerate.
  if (!t || t.nurseId !== nurse.id) throw new NotFoundError('timesheet not found');
  return { nurse, t };
}

// ---------------------------------------------------------------------------
// Nurse (N-5.1 to N-5.4)
// ---------------------------------------------------------------------------

export async function listMyTimesheets(ctx: ServiceContext): Promise<NurseTimesheetDto[]> {
  const nurse = await requireNurse(ctx);
  const rows = await ctx.repos.timesheets.listByNurse(nurse.id);
  return Promise.all(rows.reverse().map((t) => nurseDto(ctx, t)));
}

export async function getMyTimesheet(ctx: ServiceContext, id: string): Promise<NurseTimesheetDto> {
  const { t } = await ownTimesheet(ctx, id);
  return nurseDto(ctx, t);
}

/** N-5.1: a draft for a completed shift, prefilled from the clock events. */
export async function createMyTimesheet(ctx: ServiceContext, shiftId: string) {
  return ctx.repos.transaction(async () => {
    const nurse = await requireNurse(ctx);
    const shift = await ctx.repos.shifts.get(shiftId);
    const mine = shift
      ? (await ctx.repos.assignments.listByShift(shift.id)).find(
          (a) => a.nurseId === nurse.id && a.status === 'COMPLETED',
        )
      : null;
    if (!shift || !mine) throw new NotFoundError('completed shift not found');
    if (await ctx.repos.timesheets.findByShift(shift.id)) {
      throw new ConflictError('a timesheet already exists for this shift');
    }
    const times = await clockedTimes(ctx, shift, nurse.id);
    if (!times) throw new BlockedError('the shift has no accepted clock-in and clock-out');
    const minutes = prefillTimesheetMinutes({ ...times, roleTier: nurse.roleTier });
    const t = await ctx.repos.timesheets.insert({
      shiftId: shift.id,
      nurseId: nurse.id,
      ...minutes,
      surchargeTags: [],
      status: 'DRAFT',
      exceptionReason: null,
      varianceMinutes: clockVarianceMinutes({
        scheduledStart: shift.startsAt,
        scheduledEnd: shift.endsAt,
        ...times,
      }),
      submittedAt: null,
      lockedAt: null,
    });
    await audit(ctx, {
      action: 'timesheet.created',
      entityType: 'Timesheet',
      entityId: t.id,
      after: snapshot(t),
    });
    return nurseDto(ctx, t);
  });
}

/** N-5.4: editable only while Draft or returned as Exception; locked after first approval. */
export async function updateMyTimesheet(
  ctx: ServiceContext,
  id: string,
  input: UpdateTimesheetInput,
) {
  return ctx.repos.transaction(async () => {
    const { nurse, t } = await ownTimesheet(ctx, id);
    if (!canNurseEditTimesheet(t)) {
      throw new BlockedError(`a ${t.status} timesheet cannot be edited`);
    }
    const shift = await ctx.repos.shifts.get(t.shiftId);
    const times = shift ? await clockedTimes(ctx, shift, nurse.id) : null;
    if (!times) throw new BlockedError('the shift has no accepted clock events');
    const problem = validateTimesheetSplit(input, minutesBetween(times.clockIn, times.clockOut));
    if (problem) throw new BlockedError(problem);
    const updated = await ctx.repos.timesheets.update(t.id, {
      clinicalMinutes: input.clinicalMinutes,
      nonClinicalMinutes: input.nonClinicalMinutes,
      ...(input.surchargeTags ? { surchargeTags: input.surchargeTags } : {}),
    });
    await audit(ctx, {
      action: 'timesheet.edited',
      entityType: 'Timesheet',
      entityId: t.id,
      before: snapshot(t),
      after: snapshot(updated),
    });
    return nurseDto(ctx, updated);
  });
}

/** N-5.1 + BR-9. */
export async function submitMyTimesheet(ctx: ServiceContext, id: string) {
  return ctx.repos.transaction(async () => {
    const { nurse, t } = await ownTimesheet(ctx, id);
    requireCan(ctx, 'timesheet.submit', { nurseId: t.nurseId });
    const settings = await loadSettings(ctx.repos);
    const result = submitTimesheet(t, {
      varianceMinutes: t.varianceMinutes,
      toleranceMin: settings.timesheetVarianceToleranceMin,
    });
    if (!result.ok) throw new BlockedError(result.reason);
    const updated = await ctx.repos.timesheets.update(t.id, {
      status: result.to,
      exceptionReason: result.exceptionReason,
      submittedAt: ctx.now(),
    });
    await audit(ctx, {
      action: 'timesheet.submitted',
      entityType: 'Timesheet',
      entityId: t.id,
      before: snapshot(t),
      after: snapshot(updated),
    });
    if (result.exceptionReason === 'VARIANCE') {
      const shift = await ctx.repos.shifts.get(t.shiftId);
      const view = shift ? await ctx.repos.episodes.get(shift.episodeId) : null;
      await createTask(ctx, {
        type: 'TIMESHEET_EXCEPTION',
        title: `Timesheet variance: ${nurse.displayName}, ${t.varianceMinutes > 0 ? '+' : ''}${t.varianceMinutes} min`,
        description: `Clocked time differs from the schedule by more than ${settings.timesheetVarianceToleranceMin} minutes (BR-9).`,
        ownerId: view?.episode.coordinatorId ?? null,
        episodeId: view?.episode.id ?? null,
        nurseId: nurse.id,
        shiftId: t.shiftId,
        timesheetId: t.id,
      });
    }
    await recomputePayoutHoldsForNurse(ctx, nurse.id);
    return nurseDto(ctx, updated);
  });
}

// ---------------------------------------------------------------------------
// Staff: queue, variance review, approval chain (BR-9, BR-10, BR-11)
// ---------------------------------------------------------------------------

export interface StaffTimesheetDto {
  readonly id: string;
  readonly status: TimesheetRow['status'];
  readonly exceptionReason: TimesheetRow['exceptionReason'];
  readonly nurse: { readonly id: string; readonly displayName: string };
  readonly shift: {
    readonly id: string;
    readonly episodeCode: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly documentationComplete: boolean;
  };
  readonly clinicalMinutes: number;
  readonly nonClinicalMinutes: number;
  readonly surchargeTags: readonly string[];
  readonly varianceMinutes: number;
  readonly submittedAt: string | null;
  readonly locked: boolean;
  readonly requiredSteps: ApprovalStep[];
  readonly approvedSteps: ApprovalStep[];
  readonly availableSteps: ApprovalStep[];
  readonly approvals: {
    readonly step: ApprovalStep;
    readonly decision: string;
    readonly at: string;
    readonly by: string;
    readonly note: string | null;
    readonly cleared: boolean;
  }[];
}

async function staffDto(ctx: ServiceContext, t: TimesheetRow): Promise<StaffTimesheetDto> {
  const nurse = await ctx.repos.nurses.get(t.nurseId);
  const shift = await ctx.repos.shifts.get(t.shiftId);
  const view = shift ? await ctx.repos.episodes.get(shift.episodeId) : null;
  const approvals = await ctx.repos.timesheets.listApprovals(t.id);
  const progress = approvalProgress(t, approvals);
  const by = new Map<string, string>();
  for (const a of approvals) {
    if (!by.has(a.byId)) {
      const s = await ctx.repos.staffUsers.get(a.byId);
      by.set(a.byId, s ? `${s.firstName} ${s.lastName}` : 'staff');
    }
  }
  return {
    id: t.id,
    status: t.status,
    exceptionReason: t.exceptionReason,
    nurse: { id: t.nurseId, displayName: nurse?.displayName ?? '' },
    shift: {
      id: t.shiftId,
      episodeCode: view?.episode.episodeCode ?? '',
      startsAt: shift?.startsAt.toISOString() ?? '',
      endsAt: shift?.endsAt.toISOString() ?? '',
      documentationComplete: shift?.documentationComplete ?? false,
    },
    clinicalMinutes: t.clinicalMinutes,
    nonClinicalMinutes: t.nonClinicalMinutes,
    surchargeTags: t.surchargeTags,
    varianceMinutes: t.varianceMinutes,
    submittedAt: t.submittedAt?.toISOString() ?? null,
    locked: t.lockedAt !== null,
    requiredSteps: progress.required,
    approvedSteps: progress.approved,
    availableSteps: t.status === 'SUBMITTED' || t.status === 'IN_REVIEW' ? progress.available : [],
    approvals: approvals.map((a) => ({
      step: a.step,
      decision: a.decision,
      at: a.at.toISOString(),
      by: by.get(a.byId) ?? 'staff',
      note: a.note,
      cleared: a.clearedAt !== null,
    })),
  };
}

export async function listStaffTimesheets(
  ctx: ServiceContext,
  status?: readonly TimesheetRow['status'][],
): Promise<StaffTimesheetDto[]> {
  requireStaff(ctx);
  requireCan(ctx, 'task.view', {});
  const rows = await ctx.repos.timesheets.list(status ? { status } : {});
  return Promise.all(rows.filter((t) => t.status !== 'DRAFT').map((t) => staffDto(ctx, t)));
}

/** BR-9: the Care Coordinator accepts a variance Exception and sends it on for approval. */
export async function acceptTimesheetVariance(ctx: ServiceContext, id: string) {
  requireCan(ctx, 'timesheet.exception.review', {});
  return ctx.repos.transaction(async () => {
    const t = await ctx.repos.timesheets.get(id);
    if (!t) throw new NotFoundError('timesheet not found');
    const result = acceptVarianceException(t);
    if (!result.ok) throw new BlockedError(result.reason);
    const updated = await ctx.repos.timesheets.update(t.id, {
      status: result.to,
      exceptionReason: null,
    });
    await audit(ctx, {
      action: 'timesheet.varianceAccepted',
      entityType: 'Timesheet',
      entityId: t.id,
      before: snapshot(t),
      after: snapshot(updated),
    });
    for (const task of await ctx.repos.tasks.list({ status: ['OPEN', 'IN_PROGRESS'] })) {
      if (task.timesheetId === t.id) await closeTask(ctx, task.id, 'DONE');
    }
    return staffDto(ctx, updated);
  });
}

/** BR-10 + BR-11: one approver's decision. A family never approves (policy). */
export async function decideTimesheet(
  ctx: ServiceContext,
  id: string,
  input: ApprovalDecisionInput,
) {
  return ctx.repos.transaction(async () => {
    const { staffUserId } = requireStaff(ctx);
    if (ctx.principal.kind !== 'staff') throw new BlockedError('staff only');
    const t = await ctx.repos.timesheets.get(id);
    if (!t) throw new NotFoundError('timesheet not found');
    const shift = await ctx.repos.shifts.get(t.shiftId);
    const approvals = await ctx.repos.timesheets.listApprovals(t.id);
    const now = ctx.now();
    const outcome = recordApproval(
      { ...t, approvals, documentationComplete: shift?.documentationComplete ?? false },
      { actor: ctx.principal.actor, step: input.step, decision: input.decision, at: now },
    );
    if (!outcome.ok) throw new BlockedError(outcome.reason);

    const row = await ctx.repos.timesheets.insertApproval({
      timesheetId: t.id,
      step: input.step,
      decision: input.decision,
      byId: staffUserId,
      at: now,
      note: input.note ?? null,
      clearedAt: null,
    });
    if (outcome.clearApprovals) {
      for (const a of [...approvals, row].filter((x) => x.clearedAt === null)) {
        await ctx.repos.timesheets.updateApproval(a.id, { clearedAt: now });
      }
    }
    const updated = await ctx.repos.timesheets.update(t.id, {
      status: outcome.status,
      exceptionReason: outcome.exceptionReason,
      ...(outcome.lock ? { lockedAt: now } : {}),
      ...(outcome.unlock ? { lockedAt: null } : {}),
    });
    await audit(ctx, {
      action: `timesheet.approval.${input.decision.toLowerCase()}`,
      entityType: 'Timesheet',
      entityId: t.id,
      before: snapshot(t),
      after: { ...snapshot(updated), step: input.step, note: input.note ?? null },
    });
    await recomputePayoutHoldsForNurse(ctx, t.nurseId);
    return staffDto(ctx, updated);
  });
}

// ---------------------------------------------------------------------------
// BR-11: documentation flag from the clinical record system
// ---------------------------------------------------------------------------

/** Reads the shift's flag from the clinical record adapter (booleans only) and applies it. */
export async function syncDocumentationFlag(ctx: ServiceContext, shiftId: string) {
  return ctx.repos.transaction(async () => {
    const shift = await ctx.repos.shifts.get(shiftId);
    if (!shift) throw new NotFoundError('shift not found');
    const flag = await ctx.integrations.clinicalRecord.getDocumentationStatus(shiftId);
    if (flag.value !== shift.documentationComplete) {
      await ctx.repos.shifts.update(shift.id, {
        documentationComplete: flag.value,
        documentationCompleteAt: flag.value ? (flag.at ?? ctx.now()) : null,
      });
      await audit(ctx, {
        action: 'shift.documentationFlag.synced',
        entityType: 'Shift',
        entityId: shift.id,
        before: { documentationComplete: shift.documentationComplete },
        after: { documentationComplete: flag.value },
      });
    }
    const t = await ctx.repos.timesheets.findByShift(shift.id);
    if (t && flag.value && t.status === 'HELD_FOR_DOCUMENTATION') {
      const r = onDocumentationComplete(t.status);
      if (r.ok) {
        const updated = await ctx.repos.timesheets.update(t.id, { status: r.to });
        await audit(ctx, {
          action: 'timesheet.documentationComplete',
          entityType: 'Timesheet',
          entityId: t.id,
          before: snapshot(t),
          after: snapshot(updated),
        });
      }
    }
    if (t) await recomputePayoutHoldsForNurse(ctx, t.nurseId);
    return { shiftId, documentationComplete: flag.value };
  });
}

/** Phase 1 only: flip the FAKE clinical record system's flag, then sync it. */
export async function setFakeDocumentationFlag(
  ctx: ServiceContext,
  shiftId: string,
  complete: boolean,
) {
  requireCan(ctx, 'fakeVendor.control', {});
  if (!ctx.fakes) throw new BlockedError('fake vendors are not active');
  if (!(await ctx.repos.shifts.get(shiftId))) throw new NotFoundError('shift not found');
  ctx.fakes.clinicalRecord.setDocumentationComplete(shiftId, complete);
  await ctx.repos.transaction(() =>
    audit(ctx, {
      action: 'fakeVendor.documentationFlag.set',
      entityType: 'Shift',
      entityId: shiftId,
      after: { complete },
    }),
  );
  return syncDocumentationFlag(ctx, shiftId);
}

/** documentation-sync job: pull the flag for every shift whose timesheet still waits on it. */
export async function syncPendingDocumentation(ctx: ServiceContext) {
  const waiting = await ctx.repos.timesheets.list({
    status: ['SUBMITTED', 'IN_REVIEW', 'EXCEPTION', 'HELD_FOR_DOCUMENTATION'],
  });
  let completed = 0;
  for (const t of waiting) {
    const shift = await ctx.repos.shifts.get(t.shiftId);
    if (!shift || shift.documentationComplete) continue;
    const r = await syncDocumentationFlag(ctx, shift.id);
    if (r.documentationComplete) completed++;
  }
  return { checked: waiting.length, completed };
}
