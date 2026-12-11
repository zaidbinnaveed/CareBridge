import { can } from '@carebridge/domain';
import { audit } from '../audit.ts';
import { hashPassword } from '../auth/crypto.ts';
import type { ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError, UnauthorizedError } from '../errors.ts';
import { episodeOrThrow } from './operations-commercial.ts';
import { currentStaffContext, requireCan, requireStaff } from './support.ts';

export async function familyContact(ctx: ServiceContext) {
  const p = ctx.principal;
  if (p.kind !== 'family') throw new UnauthorizedError('Family sign-in required');
  const [contact] = await ctx.repos.operations.contacts.find({
    householdId: p.actor.householdId,
    portalAccountId: p.portalAccountId,
    isPrimaryPayer: true,
    deletedAt: null,
  });
  if (!contact) throw new UnauthorizedError('Family sign-in required');
  return contact;
}

export async function familyEpisode(ctx: ServiceContext, id: string) {
  const contact = await familyContact(ctx);
  const view = await episodeOrThrow(ctx, id);
  if (
    ctx.principal.kind !== 'family' ||
    !can(ctx.principal.actor, 'patient.view', {
      householdId: view.episode.householdId,
      currentNurseIds: [],
      referringPartnerId: null,
    })
  ) {
    throw new NotFoundError('Episode not found');
  }
  return { ...view, contact };
}

export async function staffFamilyEpisode(ctx: ServiceContext, id: string) {
  requireStaff(ctx);
  const view = await episodeOrThrow(ctx, id);
  requireCan(ctx, 'quote.manage', { coordinatorId: view.episode.coordinatorId });
  return view;
}

export async function provisionFamily(ctx: ServiceContext, id: string, password: string) {
  await staffFamilyEpisode(ctx, id);
  const passwordHash = await hashPassword(password);
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    const { episode } = await staffFamilyEpisode(context, id);
    if (episode.stage === 'CLOSED') throw new BlockedError('This engagement is closed');
    const [contact] = await ctx.repos.operations.contacts.find({
      householdId: episode.householdId,
      isPrimaryPayer: true,
      deletedAt: null,
    });
    if (!contact?.email) throw new BlockedError('A primary payer with an email is required');
    const email = contact.email.trim().toLowerCase();
    if (
      contact.portalAccountId ||
      (await ctx.repos.portalAccounts.findByEmail(email)) ||
      (await ctx.repos.portalAccounts.findByPendingEmail(email))
    )
      throw new ConflictError('A portal account already uses this contact or email');
    const account = await ctx.repos.portalAccounts.insert({
      type: 'FAMILY',
      email,
      emailVerifiedAt: ctx.now(),
      pendingEmail: null,
      phone: contact.phone,
      status: 'ACTIVE',
      passwordHash,
      mfaSecretEnc: null,
      mfaEnabledAt: null,
      mfaLastStep: null,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      emailConsent: contact.emailConsent,
      emailConsentAt: contact.emailConsentAt,
      smsConsent: contact.smsConsent,
      smsConsentAt: contact.smsConsentAt,
      deletedAt: null,
    });
    await ctx.repos.operations.contacts.update(contact.id, { portalAccountId: account.id });
    await audit(context, {
      action: 'family.account_provisioned',
      entityType: 'PortalAccount',
      entityId: account.id,
      after: { householdId: episode.householdId, contactId: contact.id },
    });
    return { ok: true };
  });
}

export async function commercialSigningAccess(ctx: ServiceContext, envelopeId: string) {
  if (ctx.principal.kind !== 'family' && ctx.principal.kind !== 'staff') throw new NotFoundError();
  const data = ctx.repos.operations;
  const [[agreement], [order]] = await Promise.all([
    data.agreements.find({ envelopeId }),
    data.changeOrders.find({ envelopeId }),
  ]);
  const document = agreement ?? order;
  if (!document) throw new NotFoundError();
  if (ctx.principal.kind === 'family') {
    const { episode } = await familyEpisode(ctx, document.episodeId);
    if (episode.stage === 'CLOSED') throw new NotFoundError();
    requireCan(ctx, 'contract.sign', { householdId: episode.householdId });
    return '/family/episodes/' + episode.id;
  }

  const { episode } = await staffFamilyEpisode(ctx, document.episodeId);
  if (episode.stage === 'CLOSED') throw new NotFoundError();
  const [contact] = await data.contacts.find({
    householdId: episode.householdId,
    isPrimaryPayer: true,
    deletedAt: null,
  });
  if (contact?.portalAccountId) throw new NotFoundError();
  return '/ops/episodes/' + episode.id;
}
