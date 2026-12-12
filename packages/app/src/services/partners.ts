import {
  isReferralId,
  memberInitials,
  partnerTier,
  publicInitials,
  referralOutcome,
} from '@carebridge/domain';
import type { PartnerManagementInput, PartnerReferralInput } from '@carebridge/domain/schemas';
import type { Referral } from '@carebridge/db';
import { audit } from '../audit.ts';
import { hashPassword } from '../auth/crypto.ts';
import type { ServiceContext } from '../context.ts';
import { BlockedError, ConflictError, NotFoundError, UnauthorizedError } from '../errors.ts';
import { activePartnerMembership } from '../operations-data.ts';
import { insertIntakeLead } from './operations-intake.ts';
import { currentStaffContext, requireCan, requireStaff } from './support.ts';

async function membership(ctx: ServiceContext, action: 'referral.view' | 'referral.submit') {
  const p = ctx.principal;
  if (p.kind !== 'partner') throw new UnauthorizedError('Partner sign-in required');
  const active = await activePartnerMembership(ctx.repos.operations, p.portalAccountId);
  if (!active) throw new UnauthorizedError('Partner sign-in required');
  requireCan(ctx, action, { partnerId: active.partner.id });
  return active;
}

function referralDto(referral: Referral) {
  return {
    code: referral.referralCode,
    initials: publicInitials(referral.memberInitials),
    milestone: referral.milestone,
    outcome: referralOutcome(referral.milestone),
    submittedAt: referral.submittedAt,
  };
}

export async function dashboard(ctx: ServiceContext) {
  const { partner } = await membership(ctx, 'referral.view');
  const data = ctx.repos.operations;
  const [referrals, ledger] = await Promise.all([
    data.referrals.find({ partnerId: partner.id, deletedAt: null }),
    data.points.find({ partnerId: partner.id }),
  ]);
  const points = ledger.reduce((total, row) => total + row.points, 0);
  return {
    organization: partner.name,
    points,
    tier: partnerTier(points).id,
    referrals: referrals
      .sort(
        (a, b) =>
          b.submittedAt.getTime() - a.submittedAt.getTime() ||
          b.referralCode.localeCompare(a.referralCode),
      )
      .map(referralDto),
  };
}

export async function referralDetail(ctx: ServiceContext, code: string) {
  const { partner } = await membership(ctx, 'referral.view');
  if (!isReferralId(code)) throw new NotFoundError('Referral not found');
  const [referral] = await ctx.repos.operations.referrals.find({
    referralCode: code,
    partnerId: partner.id,
    deletedAt: null,
  });
  if (!referral) throw new NotFoundError('Referral not found');
  return referralDto(referral);
}

export async function submit(ctx: ServiceContext, input: PartnerReferralInput) {
  return ctx.repos.transaction(async () => {
    const { contact, partner } = await membership(ctx, 'referral.submit');
    const [existing] = await ctx.repos.operations.referrals.find({
      partnerId: partner.id,
      partnerContactId: contact.id,
      submissionId: input.submissionId,
    });
    if (existing) {
      if (existing.deletedAt) throw new NotFoundError('Referral not found');
      return referralDto(existing);
    }
    const { referral } = await insertIntakeLead(ctx, { ...input, source: 'PARTNER' }, null, {
      partnerId: partner.id,
      partnerContactId: contact.id,
      submissionId: input.submissionId,
      memberInitials: memberInitials(input.firstInitial, input.lastInitial),
    });
    if (!referral) throw new Error('Partner lead must have a referral');
    return referralDto(referral);
  });
}

export async function listOrganizations(ctx: ServiceContext) {
  requireStaff(ctx);
  requireCan(ctx, 'partner.manage', {});
  const data = ctx.repos.operations;
  const [organizations, contacts] = await Promise.all([
    data.partners.find({ deletedAt: null }),
    data.partnerContacts.find({ deletedAt: null }),
  ]);
  return organizations
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ id, name, active }) => ({
      id,
      name,
      active,
      contacts: contacts
        .filter((contact) => contact.partnerId === id)
        .map((contact) => ({
          name: contact.firstName + ' ' + contact.lastName,
          email: contact.email,
        })),
    }));
}

export async function manage(ctx: ServiceContext, input: PartnerManagementInput) {
  requireStaff(ctx);
  requireCan(ctx, 'partner.manage', {});
  const passwordHash = input.action === 'provision' ? await hashPassword(input.password) : null;
  return ctx.repos.transaction(async () => {
    const { context } = await currentStaffContext(ctx);
    requireCan(context, 'partner.manage', {});
    const data = ctx.repos.operations;
    if (input.action === 'create') {
      const organizations = await data.partners.find({});
      if (organizations.some(({ name }) => name.toLowerCase() === input.name.toLowerCase()))
        throw new ConflictError('An organization already uses this name');
      const row = await data.partners.insert({
        name: input.name,
        active: true,
        tier: 'PARTNER',
        deletedAt: null,
      });
      await audit(context, {
        action: 'partner.created',
        entityType: 'ReferralPartner',
        entityId: row.id,
        after: { name: row.name, active: row.active },
      });
      return { id: row.id };
    }

    const [partner] = await data.partners.find({ id: input.partnerId, deletedAt: null });
    if (!partner) throw new NotFoundError('Organization not found');
    if (input.action === 'setActive') {
      if (input.active === partner.active) return { id: partner.id };
      await data.partners.update(partner.id, { active: input.active });
      if (!input.active) {
        const contacts = await data.partnerContacts.find({
          partnerId: partner.id,
          deletedAt: null,
        });
        for (const contact of contacts) {
          if (contact.portalAccountId)
            await ctx.repos.portalSessions.revokeAllForAccount(contact.portalAccountId, ctx.now());
        }
      }
      await audit(context, {
        action: 'partner.access_changed',
        entityType: 'ReferralPartner',
        entityId: partner.id,
        before: { active: partner.active },
        after: { active: input.active },
      });
      return { id: partner.id };
    }

    if (!partner.active)
      throw new BlockedError('Activate the organization before provisioning access');
    const accounts = ctx.repos.portalAccounts;
    if (
      (await accounts.findByEmail(input.email)) ||
      (await accounts.findByPendingEmail(input.email))
    )
      throw new ConflictError('A portal account already uses this email');
    const account = await accounts.insert({
      type: 'PARTNER',
      email: input.email,
      emailVerifiedAt: ctx.now(),
      pendingEmail: null,
      phone: null,
      status: 'ACTIVE',
      passwordHash,
      mfaSecretEnc: null,
      mfaEnabledAt: null,
      mfaLastStep: null,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      emailConsent: false,
      emailConsentAt: null,
      smsConsent: false,
      smsConsentAt: null,
      deletedAt: null,
    });
    const contact = await data.partnerContacts.insert({
      partnerId: partner.id,
      portalAccountId: account.id,
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: null,
      deletedAt: null,
    });
    await audit(context, {
      action: 'partner.account_provisioned',
      entityType: 'PortalAccount',
      entityId: account.id,
      after: { partnerId: partner.id, contactId: contact.id },
    });
    return { id: contact.id };
  });
}
