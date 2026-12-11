/**
 * Scheduling and the geofenced clock: N-3.1 to N-3.3, N-4.1 to N-4.5,
 * BR-1, BR-4 (via nurse-stage), BR-6, BR-7, BR-8, BR-13, plus the staff
 * actions "create shifts on a seeded episode and assign bench nurses" and
 * "review geolocation exceptions".
 */
import {
  can,
  canRequestGeoException,
  currentNurseIdsForEpisode,
  evaluateClockIn,
  evaluateClockOut,
  fatigueWarnings,
  checkRoleTier,
  findReliefShift,
  isAssignableStage,
  requiredChecklistItems,
  toNurseShiftDetailDto,
  toNurseShiftSummaryDto,
  validateShiftLength,
  type ClockEventKind,
  type FatigueWarning,
  type NurseShiftDetailDto,
  type NurseShiftSummaryDto,
  type NurseShiftSource,
} from '@carebridge/domain';
import type { CreateShiftInput, PositionInput } from '@carebridge/domain/schemas';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError, WarningRequiredError } from '../errors.ts';
import type { EpisodeView } from '../repositories.ts';
import type { ClockEventRow, GeoExceptionRow, ShiftAssignmentRow, ShiftRow } from '../records.ts';
import { closeTask, createTask } from './tasks.ts';
import { getNurseOrThrow, requireCan, requireNurse, requireStaff } from './support.ts';

const currentAssignment = (rows: readonly ShiftAssignmentRow[]) =>
  rows.find((a) => a.status === 'ASSIGNED') ?? null;

async function episodeOrThrow(ctx: ServiceContext, episodeId: string): Promise<EpisodeView> {
  const view = await ctx.repos.episodes.get(episodeId);
  if (!view) throw new NotFoundError('episode not found');
  return view;
}

async function checklistFor(ctx: ServiceContext, shift: ShiftRow) {
  const template = shift.checklistTemplateId
    ? await ctx.repos.shifts.getChecklistTemplate(shift.checklistTemplateId)
    : null;
  const items = template?.items ?? [];
  const required = new Set(
    requiredChecklistItems(
      items.map((i) => i.key),
      shift.replacementRequired,
    ),
  );
  return items.filter((i) => required.has(i.key));
}

// ---------------------------------------------------------------------------
// Staff: episodes, shift creation and assignment
// ---------------------------------------------------------------------------

export interface StaffEpisodeDto {
  readonly id: string;
  readonly episodeCode: string;
  readonly stage: string;
  readonly patientLabel: string;
  readonly city: string;
  readonly coordinatorId: string | null;
  readonly timeZone: string;
}

/** Staff see the operational profile only (policy `patient.view`). */
export async function listEpisodes(ctx: ServiceContext): Promise<StaffEpisodeDto[]> {
  requireStaff(ctx);
  const views = await ctx.repos.episodes.list();
  return views
    .filter((v) => {
      try {
        requireCan(ctx, 'patient.view', {
          householdId: v.household.id,
          currentNurseIds: [],
          referringPartnerId: null,
        });
        return true;
      } catch {
        return false;
      }
    })
    .map((v) => ({
      id: v.episode.id,
      episodeCode: v.episode.episodeCode,
      stage: v.episode.stage,
      patientLabel: v.member.displayName,
      city: v.household.city,
      coordinatorId: v.episode.coordinatorId,
      timeZone: v.episode.timeZone,
    }));
}

export async function createShift(ctx: ServiceContext, input: CreateShiftInput) {
  return ctx.repos.transaction(async () => {
    const view = await episodeOrThrow(ctx, input.episodeId);
    requireCan(ctx, 'shift.assign', { coordinatorId: view.episode.coordinatorId });
    if (view.episode.stage !== 'ACTIVE') {
      throw new BlockedError('shifts can only be created on an Active episode');
    }
    const startsAt = new Date(input.startsAt);
    const endsAt = new Date(input.endsAt);
    const length = validateShiftLength(startsAt, endsAt); // BR-6
    if (!length.ok) throw new BlockedError(`BR-6: ${length.reason}`);
    const template = await ctx.repos.shifts.getDefaultChecklistTemplate();
    const shift = await ctx.repos.shifts.insert({
      episodeId: view.episode.id,
      roleTier: input.roleTier,
      startsAt,
      endsAt,
      checklistTemplateId: template?.id ?? null,
      replacementRequired: input.replacementRequired,
      status: 'SCHEDULED',
      documentationComplete: false,
      documentationCompleteAt: null,
      deletedAt: null,
    });
    await audit(ctx, {
      action: 'shift.created',
      entityType: 'Shift',
      entityId: shift.id,
      after: {
        episodeId: shift.episodeId,
        roleTier: shift.roleTier,
        startsAt: shift.startsAt,
        endsAt: shift.endsAt,
        replacementRequired: shift.replacementRequired,
      },
    });
    return staffShiftDto(ctx, shift);
  });
}

export interface AssignResult {
  readonly shift: StaffShiftDto;
  /** BR-13 soft warnings the staff member acknowledged. */
  readonly fatigueWarnings: FatigueWarning[];
}

export async function assignShift(
  ctx: ServiceContext,
  shiftId: string,
  input: {
    nurseId: string;
    acknowledgeFatigueWarning: boolean;
    tierOverrideReason?: string | undefined;
  },
): Promise<AssignResult> {
  return ctx.repos.transaction(async () => {
    const { staffUserId } = requireStaff(ctx);
    const shift = await ctx.repos.shifts.get(shiftId);
    if (!shift) throw new NotFoundError('shift not found');
    const view = await episodeOrThrow(ctx, shift.episodeId);
    requireCan(ctx, 'shift.assign', { coordinatorId: view.episode.coordinatorId });
    if (view.episode.stage !== 'ACTIVE') {
      throw new BlockedError('shifts can only be assigned on an Active episode');
    }
    const nurse = await getNurseOrThrow(ctx, input.nurseId);

    // BR-1: only Bench Approved nurses; Bench Hold and Inactive never.
    if (!isAssignableStage(nurse.stage)) {
      throw new BlockedError(`BR-1: ${nurse.displayName} is ${nurse.stage} and cannot be assigned`);
    }
    if (shift.status !== 'SCHEDULED') throw new BlockedError(`shift is ${shift.status}`);
    if (shift.endsAt.getTime() <= ctx.now().getTime()) {
      throw new BlockedError('shift has already ended');
    }
    // Exact tier, or a Care Coordinator's recorded override to a HIGHER tier (never lower).
    const tier = checkRoleTier(
      shift.roleTier,
      nurse.roleTier,
      input.tierOverrideReason === undefined ? null : { reason: input.tierOverrideReason },
    );
    if (!tier.ok)
      throw new BlockedError(`${nurse.displayName}: ${tier.message}`, { code: tier.code });
    if (tier.overridden) {
      requireCan(ctx, 'shift.assign.tierOverride', { coordinatorId: view.episode.coordinatorId });
    }
    if (currentAssignment(await ctx.repos.assignments.listByShift(shift.id))) {
      throw new ConflictError('shift already has a nurse assigned');
    }

    const own = (await ctx.repos.assignments.listByNurse(nurse.id)).filter(
      (a) => a.status !== 'RELEASED',
    );
    const ownShifts = await ctx.repos.shifts.listByIds(own.map((a) => a.shiftId));
    const overlap = ownShifts.find(
      (s) => s.startsAt < shift.endsAt && shift.startsAt < s.endsAt && s.status !== 'CANCELLED',
    );
    if (overlap) throw new BlockedError(`${nurse.displayName} already works an overlapping shift`);

    // BR-13: fatigue is a soft warning to staff, never a block.
    const settings = await loadSettings(ctx.repos);
    const warnings = fatigueWarnings(
      [...ownShifts, shift].map((s) => ({
        episodeId: s.episodeId,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
      })),
      settings.businessTimeZone,
      {
        consecutiveLongDays: settings.fatigueConsecutiveLongDays,
        sameNurseStreakDays: settings.fatigueSameNurseStreakDays,
      },
    );
    if (warnings.length > 0 && !input.acknowledgeFatigueWarning) {
      throw new WarningRequiredError(
        'FATIGUE_WARNING',
        'BR-13 fatigue warning: confirm to assign anyway',
        { warnings },
      );
    }

    const assignment = await ctx.repos.assignments.insert({
      shiftId: shift.id,
      nurseId: nurse.id,
      assignedById: staffUserId,
      status: 'ASSIGNED',
      assignedAt: ctx.now(),
      releasedAt: null,
      releaseReason: null,
      tierOverrideReason: tier.overridden ? tier.reason : null,
    });
    if (!(await ctx.repos.channels.getChannelForEpisode(shift.episodeId))) {
      await ctx.repos.channels.createChannel(shift.episodeId);
    }
    await audit(ctx, {
      action: 'shift.assigned',
      entityType: 'ShiftAssignment',
      entityId: assignment.id,
      after: {
        shiftId: shift.id,
        nurseId: nurse.id,
        fatigueWarnings: warnings.map((w) => w.kind),
        fatigueWarningAcknowledged: warnings.length > 0,
        ...(tier.overridden
          ? {
              tierOverride: {
                shiftTier: shift.roleTier,
                nurseTier: nurse.roleTier,
                reason: tier.reason,
              },
            }
          : {}),
      },
    });
    return { shift: await staffShiftDto(ctx, shift), fatigueWarnings: warnings };
  });
}

export interface StaffShiftDto {
  readonly id: string;
  readonly episodeId: string;
  readonly episodeCode: string;
  readonly patientLabel: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timeZone: string;
  readonly roleTier: string;
  readonly status: string;
  readonly replacementRequired: boolean;
  readonly documentationComplete: boolean;
  readonly assignee: { readonly nurseId: string; readonly displayName: string } | null;
  readonly clockedInAt: string | null;
  readonly clockedOutAt: string | null;
}

async function staffShiftDto(ctx: ServiceContext, shift: ShiftRow): Promise<StaffShiftDto> {
  const view = await episodeOrThrow(ctx, shift.episodeId);
  const current =
    currentAssignment(await ctx.repos.assignments.listByShift(shift.id)) ??
    (await ctx.repos.assignments.listByShift(shift.id)).find((a) => a.status === 'COMPLETED') ??
    null;
  const nurse = current ? await ctx.repos.nurses.get(current.nurseId) : null;
  const events = (await ctx.repos.clock.listEvents(shift.id)).filter((e) => e.accepted);
  return {
    id: shift.id,
    episodeId: shift.episodeId,
    episodeCode: view.episode.episodeCode,
    patientLabel: view.member.displayName,
    startsAt: shift.startsAt.toISOString(),
    endsAt: shift.endsAt.toISOString(),
    timeZone: view.episode.timeZone,
    roleTier: shift.roleTier,
    status: shift.status,
    replacementRequired: shift.replacementRequired,
    documentationComplete: shift.documentationComplete,
    assignee: nurse ? { nurseId: nurse.id, displayName: nurse.displayName } : null,
    clockedInAt: events.find((e) => e.kind === 'IN')?.at.toISOString() ?? null,
    clockedOutAt: events.find((e) => e.kind === 'OUT')?.at.toISOString() ?? null,
  };
}

export async function listStaffShifts(
  ctx: ServiceContext,
  filter: { readonly episodeId?: string } = {},
): Promise<StaffShiftDto[]> {
  requireStaff(ctx);
  const shifts = filter.episodeId
    ? await ctx.repos.shifts.listByEpisode(filter.episodeId)
    : await ctx.repos.shifts.list();
  const out: StaffShiftDto[] = [];
  for (const s of shifts) {
    const view = await ctx.repos.episodes.get(s.episodeId);
    if (!view) continue;
    const allowed =
      ctx.principal.kind === 'staff' &&
      can(ctx.principal.actor, 'shift.view', {
        householdId: view.household.id,
        coordinatorId: view.episode.coordinatorId,
        assignedNurseIds: [],
      });
    if (allowed) out.push(await staffShiftDto(ctx, s));
  }
  return out;
}

/** Nurses a coordinator may pick for a shift: Bench Approved only (BR-1), name and tier. */
export async function listAssignableNurses(ctx: ServiceContext) {
  requireStaff(ctx);
  const nurses = await ctx.repos.nurses.list();
  return nurses
    .filter((n) => isAssignableStage(n.stage) && !n.deletedAt)
    .map((n) => ({ id: n.id, displayName: n.displayName, roleTier: n.roleTier }));
}

// ---------------------------------------------------------------------------
// Nurse: schedule and shift detail (N-3.1 to N-3.3)
// ---------------------------------------------------------------------------

async function nurseShiftSource(
  ctx: ServiceContext,
  shift: ShiftRow,
  assignment: ShiftAssignmentRow,
): Promise<NurseShiftSource> {
  const view = await episodeOrThrow(ctx, shift.episodeId);
  const checklist = await checklistFor(ctx, shift);
  const completed = await ctx.repos.clock.listCompletions(shift.id);
  return {
    id: shift.id,
    startsAt: shift.startsAt,
    endsAt: shift.endsAt,
    roleTier: shift.roleTier,
    status: shift.status,
    replacementRequired: shift.replacementRequired,
    assignmentStatus: assignment.status,
    checklistItems: checklist,
    completedItemKeys: completed.map((c) => c.itemKey),
    episode: {
      id: view.episode.id,
      timeZone: view.episode.timeZone,
      operationalInstructions: view.episode.operationalInstructions,
      member: { displayName: view.member.displayName, workingId: view.member.workingId },
      household: {
        addressLine1: view.household.addressLine1,
        addressLine2: view.household.addressLine2,
        city: view.household.city,
        region: view.household.region,
        postalCode: view.household.postalCode,
        latitude: view.household.latitude,
        longitude: view.household.longitude,
      },
    },
  };
}

/** The nurse's own assignment on a shift; anything else is "not found" (no enumeration). */
async function ownAssignment(ctx: ServiceContext, nurseId: string, shiftId: string) {
  const mine = (await ctx.repos.assignments.listByShift(shiftId)).filter(
    (a) => a.nurseId === nurseId && a.status !== 'RELEASED',
  );
  const shift = await ctx.repos.shifts.get(shiftId);
  const assignment = mine.find((a) => a.status === 'ASSIGNED') ?? mine[0];
  if (!shift || !assignment) throw new NotFoundError('shift not found');
  return { shift, assignment };
}

export async function listMyShifts(
  ctx: ServiceContext,
  range: 'upcoming' | 'past' | 'all' = 'all',
): Promise<NurseShiftSummaryDto[]> {
  const nurse = await requireNurse(ctx);
  const assignments = (await ctx.repos.assignments.listByNurse(nurse.id)).filter(
    (a) => a.status !== 'RELEASED',
  );
  const shifts = await ctx.repos.shifts.listByIds(assignments.map((a) => a.shiftId));
  const now = ctx.now().getTime();
  const out: NurseShiftSummaryDto[] = [];
  for (const s of shifts) {
    const isPast = s.endsAt.getTime() <= now || s.status === 'COMPLETED';
    if ((range === 'upcoming' && isPast) || (range === 'past' && !isPast)) continue;
    const a = assignments.find((x) => x.shiftId === s.id) as ShiftAssignmentRow;
    out.push(toNurseShiftSummaryDto(await nurseShiftSource(ctx, s, a)));
  }
  return range === 'past' ? out.reverse() : out;
}

export interface NurseClockStateDto {
  readonly clockedInAt: string | null;
  readonly clockedOutAt: string | null;
  readonly pendingGeoException: { readonly id: string; readonly kind: ClockEventKind } | null;
  /** N-4.4: replacement-required shifts only. */
  readonly relief: { readonly clockedIn: boolean } | null;
  readonly timesheetId: string | null;
}

export interface NurseShiftDetailResponse {
  readonly shift: NurseShiftDetailDto | NurseShiftSummaryDto;
  /** True while the assignment is current: the address and instructions are shown. */
  readonly operationalDetails: boolean;
  readonly clock: NurseClockStateDto;
}

/** Nurses holding a current assignment on any shift of the episode (BR-15, patient.view). */
export async function currentNurseIds(ctx: ServiceContext, episodeId: string): Promise<string[]> {
  const shifts = await ctx.repos.shifts.listByEpisode(episodeId);
  const assignments = await ctx.repos.assignments.listByShifts(shifts.map((s) => s.id));
  return currentNurseIdsForEpisode(
    episodeId,
    assignments.map((a) => ({ nurseId: a.nurseId, episodeId, status: a.status })),
  );
}

async function reliefClockedIn(ctx: ServiceContext, shift: ShiftRow): Promise<boolean> {
  const settings = await loadSettings(ctx.repos);
  const relief = findReliefShift(
    shift,
    await ctx.repos.shifts.listByEpisode(shift.episodeId),
    settings.handoverWindowMin,
  );
  if (!relief) return false;
  return (await ctx.repos.clock.listEvents(relief.id)).some((e) => e.kind === 'IN' && e.accepted);
}

async function clockState(
  ctx: ServiceContext,
  shift: ShiftRow,
  nurseId: string,
): Promise<NurseClockStateDto> {
  const events = (await ctx.repos.clock.listEvents(shift.id)).filter(
    (e) => e.nurseId === nurseId && e.accepted,
  );
  const pending = (await ctx.repos.geoExceptions.listByShift(shift.id)).find(
    (g) => g.nurseId === nurseId && g.status === 'PENDING',
  );
  const timesheet = await ctx.repos.timesheets.findByShift(shift.id);
  return {
    clockedInAt: events.find((e) => e.kind === 'IN')?.at.toISOString() ?? null,
    clockedOutAt: events.find((e) => e.kind === 'OUT')?.at.toISOString() ?? null,
    pendingGeoException: pending ? { id: pending.id, kind: pending.kind } : null,
    relief: shift.replacementRequired ? { clockedIn: await reliefClockedIn(ctx, shift) } : null,
    timesheetId: timesheet && timesheet.nurseId === nurseId ? timesheet.id : null,
  };
}

/** N-3.2 / N-3.3: every view of the service address is audited (privacy #5). */
export async function getMyShift(
  ctx: ServiceContext,
  shiftId: string,
): Promise<NurseShiftDetailResponse> {
  const nurse = await requireNurse(ctx);
  const { shift, assignment } = await ownAssignment(ctx, nurse.id, shiftId);
  const view = await episodeOrThrow(ctx, shift.episodeId);
  const source = await nurseShiftSource(ctx, shift, assignment);
  // Policy `patient.view`: the operational patient view only while this assignment is current.
  const operational =
    assignment.status === 'ASSIGNED' &&
    can({ kind: 'nurse', nurseId: nurse.id }, 'patient.view', {
      householdId: view.household.id,
      currentNurseIds: await currentNurseIds(ctx, shift.episodeId),
      referringPartnerId: null,
    });
  if (operational) {
    await ctx.repos.transaction(() =>
      audit(ctx, {
        action: 'shift.address.viewed',
        entityType: 'Shift',
        entityId: shift.id,
        after: { episodeId: shift.episodeId },
      }),
    );
  }
  return {
    shift: operational ? toNurseShiftDetailDto(source) : toNurseShiftSummaryDto(source),
    operationalDetails: operational,
    clock: await clockState(ctx, shift, nurse.id),
  };
}

// ---------------------------------------------------------------------------
// Nurse: clock in / out, checklist, geolocation exceptions (N-4.x)
// ---------------------------------------------------------------------------

const site = (v: EpisodeView) => ({ lat: v.household.latitude, lng: v.household.longitude });

async function recordClockEvent(
  ctx: ServiceContext,
  shift: ShiftRow,
  nurseId: string,
  kind: ClockEventKind,
  p: { at: Date; lat: number; lng: number; accuracyM: number; distanceM: number },
  accepted: boolean,
  geoExceptionId: string | null,
): Promise<ClockEventRow> {
  const event = await ctx.repos.clock.insertEvent({
    shiftId: shift.id,
    nurseId,
    kind,
    at: p.at,
    lat: p.lat,
    lng: p.lng,
    accuracyM: Math.round(p.accuracyM),
    distanceM: p.distanceM,
    accepted,
    geoExceptionId,
  });
  await audit(ctx, {
    action: accepted ? `clock.${kind.toLowerCase()}` : `clock.${kind.toLowerCase()}.refused`,
    entityType: 'ClockEvent',
    entityId: event.id,
    after: {
      shiftId: shift.id,
      distanceM: p.distanceM,
      accuracyM: event.accuracyM,
      accepted,
      geoExceptionId,
    },
  });
  if (accepted) await applyAcceptedClockEvent(ctx, shift, nurseId, kind);
  return event;
}

/** Shift and assignment state after an accepted clock event. */
async function applyAcceptedClockEvent(
  ctx: ServiceContext,
  shift: ShiftRow,
  nurseId: string,
  kind: ClockEventKind,
) {
  const to = kind === 'IN' ? 'IN_PROGRESS' : 'COMPLETED';
  await ctx.repos.shifts.update(shift.id, { status: to });
  await audit(ctx, {
    action: 'shift.status.changed',
    entityType: 'Shift',
    entityId: shift.id,
    before: { status: shift.status },
    after: { status: to },
  });
  if (kind === 'OUT') {
    const a = (await ctx.repos.assignments.listByShift(shift.id)).find(
      (x) => x.nurseId === nurseId && x.status === 'ASSIGNED',
    );
    if (a) {
      await ctx.repos.assignments.update(a.id, { status: 'COMPLETED' });
      await audit(ctx, {
        action: 'shift.assignment.completed',
        entityType: 'ShiftAssignment',
        entityId: a.id,
        before: { status: 'ASSIGNED' },
        after: { status: 'COMPLETED' },
      });
    }
  }
}

export type ClockResult =
  | { readonly ok: true; readonly clock: NurseClockStateDto }
  | {
      readonly ok: false;
      readonly blocks: string[];
      readonly distanceM: number;
      readonly missingItems?: string[];
      /** N-4.5: offered when GPS drift (the geofence alone) blocks a valid clock event. */
      readonly canRequestException: boolean;
    };

async function clockPreconditions(ctx: ServiceContext, shiftId: string) {
  const nurse = await requireNurse(ctx);
  const { shift, assignment } = await ownAssignment(ctx, nurse.id, shiftId);
  if (assignment.status !== 'ASSIGNED') throw new BlockedError('this shift is finished');
  const view = await episodeOrThrow(ctx, shift.episodeId);
  const events = (await ctx.repos.clock.listEvents(shift.id)).filter(
    (e) => e.nurseId === nurse.id && e.accepted,
  );
  const settings = await loadSettings(ctx.repos);
  return { nurse, shift, view, events, settings };
}

/** N-4.1 / BR-7. */
export async function clockIn(
  ctx: ServiceContext,
  shiftId: string,
  position: PositionInput,
): Promise<ClockResult> {
  return ctx.repos.transaction(async () => {
    const { nurse, shift, view, events, settings } = await clockPreconditions(ctx, shiftId);
    if (events.some((e) => e.kind === 'IN')) throw new ConflictError('already clocked in');
    const now = ctx.now();
    const decision = evaluateClockIn({
      now,
      shiftStartsAt: shift.startsAt,
      shiftEndsAt: shift.endsAt,
      site: site(view),
      position,
      radiusM: settings.geofenceRadiusM,
      windowBeforeStartMin: settings.clockWindowBeforeStartMin,
    });
    await recordClockEvent(
      ctx,
      shift,
      nurse.id,
      'IN',
      { at: now, ...position, distanceM: decision.distanceM },
      decision.allowed,
      null,
    );
    if (!decision.allowed) {
      return {
        ok: false,
        blocks: decision.blocks,
        distanceM: decision.distanceM,
        canRequestException: canRequestGeoException(decision),
      };
    }
    return { ok: true, clock: await clockState(ctx, shift, nurse.id) };
  });
}

async function clockOutDecision(
  ctx: ServiceContext,
  shift: ShiftRow,
  view: EpisodeView,
  position: PositionInput,
  radiusM: number,
  approvedGeoException: boolean,
) {
  const items = await checklistFor(ctx, shift);
  const completed = await ctx.repos.clock.listCompletions(shift.id);
  return evaluateClockOut({
    site: site(view),
    position,
    radiusM,
    approvedGeoException,
    templateItemKeys: items.map((i) => i.key),
    completedItemKeys: completed.map((c) => c.itemKey),
    replacementRequired: shift.replacementRequired,
    reliefNurseClockedIn: await reliefClockedIn(ctx, shift),
  });
}

/** N-4.2, N-4.3, N-4.4 / BR-7, BR-8. */
export async function clockOut(
  ctx: ServiceContext,
  shiftId: string,
  position: PositionInput,
): Promise<ClockResult> {
  return ctx.repos.transaction(async () => {
    const { nurse, shift, view, events, settings } = await clockPreconditions(ctx, shiftId);
    if (!events.some((e) => e.kind === 'IN')) throw new BlockedError('clock in first');
    if (events.some((e) => e.kind === 'OUT')) throw new ConflictError('already clocked out');
    const decision = await clockOutDecision(
      ctx,
      shift,
      view,
      position,
      settings.geofenceRadiusM,
      false,
    );
    await recordClockEvent(
      ctx,
      shift,
      nurse.id,
      'OUT',
      { at: ctx.now(), ...position, distanceM: decision.distanceM },
      decision.allowed,
      null,
    );
    if (!decision.allowed) {
      return {
        ok: false,
        blocks: decision.blocks,
        distanceM: decision.distanceM,
        missingItems: decision.missingItems,
        canRequestException: canRequestGeoException(decision),
      };
    }
    return { ok: true, clock: await clockState(ctx, shift, nurse.id) };
  });
}

/** N-4.2: tick a checklist item (after clocking in). */
export async function tickChecklistItem(ctx: ServiceContext, shiftId: string, itemKey: string) {
  return ctx.repos.transaction(async () => {
    const { nurse, shift, events } = await clockPreconditions(ctx, shiftId);
    if (!events.some((e) => e.kind === 'IN')) throw new BlockedError('clock in first');
    const items = await checklistFor(ctx, shift);
    if (!items.some((i) => i.key === itemKey)) throw new NotFoundError('no such checklist item');
    const done = await ctx.repos.clock.listCompletions(shift.id);
    if (!done.some((c) => c.itemKey === itemKey)) {
      const row = await ctx.repos.clock.insertCompletion({
        shiftId: shift.id,
        itemKey,
        completedByNurseId: nurse.id,
        completedAt: ctx.now(),
      });
      await audit(ctx, {
        action: 'checklist.item.completed',
        entityType: 'ChecklistCompletion',
        entityId: row.id,
        after: { shiftId: shift.id, itemKey },
      });
    }
    return getMyShift(ctx, shiftId);
  });
}

/**
 * N-4.5: GPS drift blocks a valid clock event. The event is recorded as
 * pending and a Task goes to the episode's Care Coordinator.
 */
export async function requestGeoException(
  ctx: ServiceContext,
  shiftId: string,
  input: { kind: ClockEventKind; position: PositionInput; reason: string },
): Promise<{ id: string; status: 'PENDING' }> {
  return ctx.repos.transaction(async () => {
    const { nurse, shift, view, events, settings } = await clockPreconditions(ctx, shiftId);
    const pending = (await ctx.repos.geoExceptions.listByShift(shift.id)).find(
      (g) => g.nurseId === nurse.id && g.kind === input.kind && g.status === 'PENDING',
    );
    if (pending) throw new ConflictError('an exception for this clock event is already pending');
    if (events.some((e) => e.kind === input.kind)) {
      throw new ConflictError(`already clocked ${input.kind === 'IN' ? 'in' : 'out'}`);
    }
    if (input.kind === 'OUT' && !events.some((e) => e.kind === 'IN')) {
      throw new BlockedError('clock in first');
    }
    const now = ctx.now();
    const decision =
      input.kind === 'IN'
        ? evaluateClockIn({
            now,
            shiftStartsAt: shift.startsAt,
            shiftEndsAt: shift.endsAt,
            site: site(view),
            position: input.position,
            radiusM: settings.geofenceRadiusM,
            windowBeforeStartMin: settings.clockWindowBeforeStartMin,
          })
        : await clockOutDecision(ctx, shift, view, input.position, settings.geofenceRadiusM, false);
    if (!canRequestGeoException(decision)) {
      throw new BlockedError(
        decision.allowed
          ? 'you are inside the geofence: clock normally'
          : `an exception only covers GPS drift; also blocked by: ${decision.blocks.filter((b) => b !== 'OUTSIDE_GEOFENCE').join(', ')}`,
      );
    }
    const geo = await ctx.repos.geoExceptions.insert({
      shiftId: shift.id,
      nurseId: nurse.id,
      kind: input.kind,
      clockEventDraft: {
        at: now.toISOString(),
        lat: input.position.lat,
        lng: input.position.lng,
        accuracyM: Math.round(input.position.accuracyM),
        distanceM: decision.distanceM,
      },
      reason: input.reason,
      status: 'PENDING',
      reviewedById: null,
      reviewedAt: null,
    });
    await audit(ctx, {
      action: 'geoException.requested',
      entityType: 'GeoException',
      entityId: geo.id,
      after: { shiftId: shift.id, kind: input.kind, distanceM: decision.distanceM },
    });
    await createTask(ctx, {
      type: 'GEO_EXCEPTION',
      title: `Geolocation exception: ${nurse.displayName} clock-${input.kind === 'IN' ? 'in' : 'out'} on ${view.episode.episodeCode}`,
      description: `Device was ${decision.distanceM} m from the service address. Reason given: ${input.reason}`,
      ownerId: view.episode.coordinatorId,
      episodeId: view.episode.id,
      nurseId: nurse.id,
      shiftId: shift.id,
      geoExceptionId: geo.id,
    });
    return { id: geo.id, status: 'PENDING' };
  });
}

// ---------------------------------------------------------------------------
// Staff: geolocation exception review
// ---------------------------------------------------------------------------

export interface StaffGeoExceptionDto {
  readonly id: string;
  readonly shiftId: string;
  readonly episodeCode: string;
  readonly nurse: { readonly id: string; readonly displayName: string };
  readonly kind: ClockEventKind;
  readonly reason: string;
  readonly distanceM: number;
  readonly requestedAt: string;
  readonly status: GeoExceptionRow['status'];
}

export async function listGeoExceptions(
  ctx: ServiceContext,
  status?: GeoExceptionRow['status'],
): Promise<StaffGeoExceptionDto[]> {
  requireCan(ctx, 'task.view', {});
  const rows = await ctx.repos.geoExceptions.list(status ? { status } : {});
  const out: StaffGeoExceptionDto[] = [];
  for (const g of rows) {
    const shift = await ctx.repos.shifts.get(g.shiftId);
    const view = shift ? await ctx.repos.episodes.get(shift.episodeId) : null;
    const nurse = await ctx.repos.nurses.get(g.nurseId);
    if (!view || !nurse) continue;
    out.push({
      id: g.id,
      shiftId: g.shiftId,
      episodeCode: view.episode.episodeCode,
      nurse: { id: nurse.id, displayName: nurse.displayName },
      kind: g.kind,
      reason: g.reason,
      distanceM: g.clockEventDraft.distanceM,
      requestedAt: g.clockEventDraft.at,
      status: g.status,
    });
  }
  return out;
}

/** N-4.5 acceptance: "staff approval records the clock event". */
export async function reviewGeoException(
  ctx: ServiceContext,
  geoExceptionId: string,
  decision: 'APPROVED' | 'REJECTED',
): Promise<StaffGeoExceptionDto> {
  return ctx.repos.transaction(async () => {
    const { staffUserId } = requireStaff(ctx);
    const geo = await ctx.repos.geoExceptions.get(geoExceptionId);
    if (!geo) throw new NotFoundError('geolocation exception not found');
    const shift = await ctx.repos.shifts.get(geo.shiftId);
    if (!shift) throw new NotFoundError('shift not found');
    const view = await episodeOrThrow(ctx, shift.episodeId);
    requireCan(ctx, 'geoException.review', { coordinatorId: view.episode.coordinatorId });
    if (geo.status !== 'PENDING') throw new ConflictError(`already ${geo.status}`);

    if (decision === 'APPROVED') {
      const d = geo.clockEventDraft;
      if (geo.kind === 'OUT') {
        const settings = await loadSettings(ctx.repos);
        const out = await clockOutDecision(
          ctx,
          shift,
          view,
          { lat: d.lat, lng: d.lng, accuracyM: d.accuracyM },
          settings.geofenceRadiusM,
          true,
        );
        if (!out.allowed) {
          throw new BlockedError(`clock-out still blocked: ${out.blocks.join(', ')}`);
        }
      }
      await recordClockEvent(
        ctx,
        shift,
        geo.nurseId,
        geo.kind,
        {
          at: new Date(d.at),
          lat: d.lat,
          lng: d.lng,
          accuracyM: d.accuracyM,
          distanceM: d.distanceM,
        },
        true,
        geo.id,
      );
    }
    await ctx.repos.geoExceptions.update(geo.id, {
      status: decision,
      reviewedById: staffUserId,
      reviewedAt: ctx.now(),
    });
    await audit(ctx, {
      action: `geoException.${decision.toLowerCase()}`,
      entityType: 'GeoException',
      entityId: geo.id,
      before: { status: geo.status },
      after: { status: decision },
    });
    for (const task of await ctx.repos.tasks.list({ geoExceptionId: geo.id })) {
      await closeTask(ctx, task.id, 'DONE');
    }
    const [dto] = (await listGeoExceptions(ctx)).filter((x) => x.id === geo.id);
    return dto as StaffGeoExceptionDto;
  });
}
