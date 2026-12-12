import {
  callbackDeadline,
  can,
  isValidPostalCode,
  memberInitials,
  partnerTier,
  transitionEpisode,
  type OperationsCommand,
} from '@carebridge/domain';
import type { Lead, Referral } from '@carebridge/db';
import { audit } from '../audit.ts';
import { loadSettings, type ServiceContext } from '../context.ts';
import { BlockedError, ForbiddenError, NotFoundError } from '../errors.ts';
import { createTask } from './tasks.ts';
import { requireCan, requireStaff } from './support.ts';

export function canReadLead(ctx: ServiceContext, lead: Lead) {
  if (ctx.principal.kind !== 'staff' || !can(ctx.principal.actor, 'lead.view', {})) return false;
  const { actor, staffUserId } = ctx.principal;
  return (
    actor.roles.some(
      (role) => role === 'CLINICAL_EXEC' || role === 'OPS_EXEC' || role === 'AUDITOR',
    ) ||
    lead.assignedToId === staffUserId ||
    (actor.roles.includes('MEDICAL_ASSISTANT') && !lead.episodeId) ||
    (actor.roles.includes('CARE_COORDINATOR') && !lead.assignedToId)
  );
}

async function workLead(ctx: ServiceContext, id: string) {
  requireStaff(ctx);
  requireCan(ctx, 'lead.work', {});
  const [lead] = await ctx.repos.operations.leads.find({ id, deletedAt: null });
  if (!lead) throw new NotFoundError('Lead not found');
  if (!canReadLead(ctx, lead)) throw new ForbiddenError('Lead is outside your intake queue');
  return lead;
}

export async function listLeads(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'lead.view', {});
  const data = ctx.repos.operations;
  const [leads, referrals] = await Promise.all([
    data.leads.find({ deletedAt: null }),
    data.referrals.find({ deletedAt: null }),
  ]);
  const referralCodes = new Map(
    referrals.map((referral) => [referral.leadId, referral.referralCode]),
  );
  return leads
    .filter((lead) => canReadLead(ctx, lead))
    .reverse()
    .map((lead) => ({
      id: lead.id,
      source: lead.source,
      status: lead.status,
      contactName: lead.contactName,
      contactPhone: lead.contactPhone,
      contactEmail: lead.contactEmail,
      postalCode: lead.postalCode,
      callbackDueAt: lead.callbackDueAt,
      firstContactedAt: lead.firstContactedAt,
      overdue:
        lead.status === 'NEW' && lead.callbackDueAt !== null && lead.callbackDueAt < ctx.now(),
      callbackMetSla:
        lead.firstContactedAt && lead.callbackDueAt
          ? lead.firstContactedAt <= lead.callbackDueAt
          : null,
      episodeId: lead.episodeId,
      referralCode: referralCodes.get(lead.id) ?? null,
    }));
}

export async function coordinatorOptions(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'lead.work', {});
  return (await ctx.repos.staffUsers.list())
    .filter(
      (staff) =>
        staff.status === 'ACTIVE' && !staff.deletedAt && staff.roles.includes('CARE_COORDINATOR'),
    )
    .map((staff) => ({ id: staff.id, name: staff.firstName + ' ' + staff.lastName }));
}

export async function createLead(
  ctx: ServiceContext,
  input: Extract<OperationsCommand, { action: 'createLead' }>,
) {
  const { staffUserId } = requireStaff(ctx);
  requireCan(ctx, 'lead.work', {});
  return ctx.repos.transaction(async () => {
    const { lead } = await insertIntakeLead(ctx, input, staffUserId);
    return { id: lead.id };
  });
}

type LeadInput = Omit<Extract<OperationsCommand, { action: 'createLead' }>, 'action'>;
type PartnerSubmission = Pick<Referral, 'partnerId' | 'partnerContactId'> &
  Pick<Referral, 'submissionId' | 'memberInitials'>;

/** Creates the queue entry and any referral in the caller's transaction. */
export async function insertIntakeLead(
  ctx: ServiceContext,
  input: LeadInput,
  assignedToId: string | null,
  submission?: PartnerSubmission,
) {
  const data = ctx.repos.operations;
  const settings = await loadSettings(ctx.repos);
  if (!isValidPostalCode(input.postalCode, settings)) {
    throw new BlockedError('Postal code does not match the configured format');
  }
  const now = ctx.now();
  const [hours, holidays] = await Promise.all([data.hours.find({}), data.holidays.find({})]);
  const callbackDueAt = callbackDeadline(
    now,
    settings.callbackBusinessMinutes,
    hours,
    new Set(holidays.map((holiday) => holiday.date.toISOString().slice(0, 10))),
  );
  if (!callbackDueAt) throw new BlockedError('Configure business hours before accepting new leads');
  const lead = await data.leads.insert({
    source: input.source,
    status: 'NEW',
    postalCode: input.postalCode,
    contactName: input.contactName,
    contactPhone: input.contactPhone ?? null,
    contactEmail: input.contactEmail ?? null,
    receivedAt: now,
    callbackDueAt,
    firstContactedAt: null,
    assignedToId,
    episodeId: null,
    deletedAt: null,
  });
  await audit(ctx, {
    action: 'lead.created',
    entityType: 'Lead',
    entityId: lead.id,
    after: { source: lead.source, callbackDueAt, assignedToId },
  });
  if (input.source !== 'PARTNER') return { lead, referral: null };

  const referral = await data.referrals.insert({
    referralCode: await data.allocateCode('referral', settings.businessTimeZone, now),
    partnerId: submission?.partnerId ?? null,
    partnerContactId: submission?.partnerContactId ?? null,
    submissionId: submission?.submissionId ?? null,
    leadId: lead.id,
    milestone: 'SUBMITTED',
    memberInitials: submission?.memberInitials ?? null,
    submittedAt: now,
    deletedAt: null,
  });
  await audit(ctx, {
    action: 'referral.created',
    entityType: 'Referral',
    entityId: referral.id,
    after: { referralCode: referral.referralCode, leadId: lead.id, partnerId: referral.partnerId },
  });
  return { lead, referral };
}

export async function referralMilestone(
  ctx: ServiceContext,
  leadId: string,
  milestone:
    | 'CONTACTED'
    | 'ASSESSMENT_SCHEDULED'
    | 'QUOTED'
    | 'CONTRACTED'
    | 'CARE_STARTED'
    | 'CLOSED_NOT_ADMITTED',
  memberInitials?: string,
) {
  const data = ctx.repos.operations;
  const [referral] = await data.referrals.find({ leadId, deletedAt: null });
  if (!referral || referral.milestone === milestone) return;
  await data.referrals.update(referral.id, {
    milestone,
    ...(memberInitials ? { memberInitials } : {}),
  });
  await audit(ctx, {
    action: 'referral.milestone',
    entityType: 'Referral',
    entityId: referral.id,
    before: { milestone: referral.milestone },
    after: { milestone },
  });
  if (milestone === 'CARE_STARTED' && referral.partnerId) {
    const reason = 'CARE_STARTED';
    const entries = await data.points.find({ partnerId: referral.partnerId });
    if (entries.some((entry) => entry.referralId === referral.id && entry.reason === reason))
      return;
    const { partnerCareStartedPoints: points } = await loadSettings(ctx.repos);
    const entry = await data.points.insert({
      partnerId: referral.partnerId,
      referralId: referral.id,
      points,
      reason,
      occurredAt: ctx.now(),
    });
    const tier = partnerTier(entries.reduce((total, row) => total + row.points, points)).id;
    await data.partners.update(referral.partnerId, { tier });
    await audit(ctx, {
      action: 'partner.points_awarded',
      entityType: 'PointsLedger',
      entityId: entry.id,
      after: { partnerId: referral.partnerId, referralId: referral.id, points, tier },
    });
  }
}

export async function recordContact(ctx: ServiceContext, id: string) {
  return ctx.repos.transaction(async () => {
    const lead = await workLead(ctx, id);
    if (lead.firstContactedAt) return { id };
    if (lead.status !== 'NEW') throw new BlockedError('This lead is no longer open for callback');
    const firstContactedAt = ctx.now();
    await ctx.repos.operations.leads.update(id, { firstContactedAt, status: 'IN_PROGRESS' });
    await audit(ctx, {
      action: 'lead.contacted',
      entityType: 'Lead',
      entityId: id,
      after: {
        firstContactedAt,
        metSla: lead.callbackDueAt !== null && firstContactedAt <= lead.callbackDueAt,
      },
    });
    await referralMilestone(ctx, id, 'CONTACTED');
    return { id };
  });
}

export async function closeLead(
  ctx: ServiceContext,
  input: Extract<OperationsCommand, { action: 'closeLead' }>,
) {
  return ctx.repos.transaction(async () => {
    const lead = await workLead(ctx, input.id);
    if (lead.status === 'CLOSED_LOST') return { id: lead.id };
    if (lead.episodeId) throw new BlockedError('Close the converted record from its episode');
    await ctx.repos.operations.leads.update(lead.id, { status: 'CLOSED_LOST' });
    await referralMilestone(ctx, lead.id, 'CLOSED_NOT_ADMITTED');
    await audit(ctx, {
      action: 'lead.closed',
      entityType: 'Lead',
      entityId: lead.id,
      before: { status: lead.status },
      after: { status: 'CLOSED_LOST', reason: input.reason },
    });
    return { id: lead.id };
  });
}

export async function completeIntake(
  ctx: ServiceContext,
  input: Extract<OperationsCommand, { action: 'intake' }>,
) {
  return ctx.repos.transaction(async () => {
    const lead = await workLead(ctx, input.id);
    if (lead.episodeId) return { id: lead.episodeId };
    if (lead.status !== 'IN_PROGRESS' || !lead.firstContactedAt) {
      throw new BlockedError('Record the callback before completing intake');
    }
    const data = ctx.repos.operations;
    const [serviceArea] = await data.postalCodes.find({
      postalCode: lead.postalCode,
      active: true,
    });
    if (!serviceArea) throw new BlockedError('Postal code is outside the configured service area');
    const coordinator = await ctx.repos.staffUsers.get(input.coordinatorId);
    if (
      !coordinator ||
      coordinator.status !== 'ACTIVE' ||
      coordinator.deletedAt ||
      !coordinator.roles.includes('CARE_COORDINATOR')
    ) {
      throw new BlockedError('Select an active Care Coordinator');
    }
    const { businessTimeZone } = await loadSettings(ctx.repos);
    const now = ctx.now();
    const code = await data.allocateCode('episode', businessTimeZone, now);
    const household = await data.households.insert({
      name: input.lastName + ' household',
      addressLine1: input.addressLine1,
      addressLine2: null,
      city: input.city,
      region: input.region,
      postalCode: lead.postalCode,
      latitude: input.latitude,
      longitude: input.longitude,
      timeZone: businessTimeZone,
      deletedAt: null,
    });
    const initials = memberInitials(input.firstName, input.lastName);
    const member = await data.members.insert({
      householdId: household.id,
      firstName: input.firstName,
      lastName: input.lastName,
      displayName: input.firstName,
      maskedName: initials ?? 'Member',
      workingId: code.replace('EOC-', 'MBR-'),
      deletedAt: null,
    });
    const contact = await data.contacts.insert({
      householdId: household.id,
      portalAccountId: null,
      firstName: input.payerFirstName,
      lastName: input.payerLastName,
      relationship: null,
      email: input.payerEmail,
      phone: lead.contactPhone,
      isPrimaryPayer: true,
      smsConsent: input.smsConsent,
      smsConsentAt: input.smsConsent ? now : null,
      emailConsent: input.emailConsent,
      emailConsentAt: input.emailConsent ? now : null,
      paymentMethodReference: null,
      paymentMethodVerifiedAt: null,
      deletedAt: null,
    });
    const discovery = transitionEpisode('INTAKE', 'START_DISCOVERY', {
      agreementSigned: false,
      paymentMethodVerified: false,
      retainerBalanceCents: 0,
      retainerTargetCents: 0,
      intakeComplete: true,
    });
    if (!discovery.ok) throw new BlockedError(discovery.reason);
    const episode = await data.episodes.insert({
      episodeCode: code,
      householdId: household.id,
      memberId: member.id,
      stage: discovery.to,
      stageChangedAt: now,
      coordinatorId: coordinator.id,
      timeZone: businessTimeZone,
      operationalInstructions: null,
      carePlanCreated: false,
      legalHold: false,
      deletedAt: null,
    });
    await data.leads.update(lead.id, {
      episodeId: episode.id,
      assignedToId: coordinator.id,
      status: 'CONVERTED',
    });
    await audit(ctx, {
      action: 'lead.intake_completed',
      entityType: 'Lead',
      entityId: lead.id,
      before: { status: lead.status, assignedToId: lead.assignedToId },
      after: {
        episodeId: episode.id,
        householdId: household.id,
        memberId: member.id,
        payerContactId: contact.id,
        coordinatorId: coordinator.id,
        stage: episode.stage,
        smsConsent: contact.smsConsent,
        emailConsent: contact.emailConsent,
      },
    });
    await referralMilestone(ctx, lead.id, 'ASSESSMENT_SCHEDULED', initials ?? undefined);
    await createTask(ctx, {
      type: 'HANDOFF',
      title: 'Coordinate external RN assessment',
      ownerId: coordinator.id,
      episodeId: episode.id,
    });
    return { id: episode.id };
  });
}
