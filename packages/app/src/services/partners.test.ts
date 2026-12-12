import { randomUUID } from 'node:crypto';
import { partnerReferralInput } from '@carebridge/domain/schemas';
import { expect, it } from 'vitest';
import {
  createAuthLimits,
  resolveSession,
  signIn,
  startMfaEnrolment,
  verifyMfa,
} from '../auth/service.ts';
import { totpCode } from '../auth/totp.ts';
import { partnerPrincipal } from '../context.ts';
import { createHarness, DEV_PASSWORD } from '../test/harness.ts';
import * as operations from './operations.ts';
import * as partners from './partners.ts';

async function setup() {
  const h = await createHarness();
  const exec = h.staff('OPS_EXEC');
  const ma = h.staff('MEDICAL_ASSISTANT');
  const data = h.app.deps.repos.operations;
  async function organization(name: string) {
    return (await partners.manage(exec, { action: 'create', name })).id;
  }
  async function contact(partnerId: string, label: string) {
    const email = label + '@partner.test';
    const { id } = await partners.manage(exec, {
      action: 'provision',
      partnerId,
      firstName: 'Casey',
      lastName: 'Referrer',
      email,
      password: DEV_PASSWORD,
    });
    const [record] = await data.partnerContacts.find({ id });
    const accountId = record!.portalAccountId!;
    const ctx = { ...exec, principal: partnerPrincipal(partnerId, accountId) };
    return { ctx, accountId, email };
  }
  return { h, exec, ma, data, organization, contact };
}

const input = () =>
  partnerReferralInput.parse({
    submissionId: randomUUID(),
    firstInitial: 'M',
    lastInitial: 'P',
    contactName: 'Private callback name',
    contactEmail: 'private-callback@example.test',
    postalCode: '10001',
  });

it('creates a single queue entry across retries and protects organization scope and referral outputs', async () => {
  const { h, exec, ma, data, organization, contact } = await setup();
  const org = await organization('Clinic One');
  const otherOrg = await organization('Clinic Two');
  const first = await contact(org, 'first');
  const colleague = await contact(org, 'colleague');
  const other = await contact(otherOrg, 'other');
  await expect(partners.manage(ma, { action: 'create', name: 'Unauthorized' })).rejects.toThrow(
    /partner.manage/,
  );
  await expect(partners.manage(exec, { action: 'create', name: 'clinic one' })).rejects.toThrow(
    /already/,
  );

  const request = input();
  expect(partnerReferralInput.safeParse({ ...request, clinicalNotes: 'private' }).success).toBe(
    false,
  );
  expect(partnerReferralInput.safeParse({ ...request, contactEmail: undefined }).success).toBe(
    false,
  );
  await expect(partners.submit(first.ctx, { ...request, postalCode: 'invalid' })).rejects.toThrow(
    /postal code/i,
  );
  expect(await data.referrals.find({ partnerId: org })).toEqual([]);
  expect(await data.leads.find({ contactName: request.contactName })).toEqual([]);

  const [firstResult, retry] = await Promise.all([
    partners.submit(first.ctx, request),
    partners.submit(first.ctx, request),
  ]);
  expect(firstResult).toEqual(retry);
  expect(firstResult).toEqual({
    code: expect.stringMatching(/^REF-2026-\d+$/),
    initials: 'M. P.',
    milestone: 'SUBMITTED',
    outcome: 'PENDING',
    submittedAt: h.app.deps.now(),
  });
  const queue = await operations.listLeads(ma);
  expect(queue).toEqual([
    expect.objectContaining({
      referralCode: firstResult.code,
      contactName: request.contactName,
      contactEmail: request.contactEmail,
      callbackDueAt: expect.any(Date),
    }),
  ]);
  expect(await partners.referralDetail(colleague.ctx, firstResult.code)).toEqual(firstResult);
  await expect(partners.referralDetail(other.ctx, firstResult.code)).rejects.toThrow(/not found/i);
  expect((await partners.dashboard(other.ctx)).referrals).toEqual([]);
  expect((await partners.submit(other.ctx, request)).code).not.toEqual(firstResult.code);

  const [row] = await data.referrals.find({ referralCode: firstResult.code });
  await data.referrals.update(row!.id, { memberInitials: 'Full Member Name' });
  expect((await partners.referralDetail(first.ctx, firstResult.code)).initials).toBeNull();
  await operations.execute(ma, { action: 'contact', id: queue[0]!.id });
  const close = { action: 'closeLead', id: queue[0]!.id, reason: 'WITHDREW' } as const;
  await operations.execute(ma, close);
  await operations.execute(ma, close);
  expect(await partners.dashboard(first.ctx)).toEqual({
    organization: 'Clinic One',
    tier: 'PARTNER',
    points: 0,
    referrals: [
      { ...firstResult, initials: null, milestone: 'CLOSED_NOT_ADMITTED', outcome: 'NOT_ADMITTED' },
    ],
  });
  expect(await h.app.deps.repos.audit.list({ action: 'referral.created' })).toContainEqual(
    expect.objectContaining({
      entityId: row!.id,
      actorPortalAccountId: first.accountId,
    }),
  );
}, 60_000);

it('rolls back activation and points together and credits one admission across retries', async () => {
  const { h, data, ma, organization, contact } = await setup();
  const org = await organization('Clinic');
  const { ctx } = await contact(org, 'award');
  const referral = await partners.submit(ctx, input());
  const [lead] = await operations.listLeads(ma);
  const cc = h.staff('CARE_COORDINATOR');
  await operations.execute(ma, { action: 'contact', id: lead!.id });
  const { id } = await operations.execute(ma, {
    action: 'intake',
    id: lead!.id,
    coordinatorId: h.staffId('CARE_COORDINATOR'),
    firstName: 'Member',
    lastName: 'Patient',
    payerFirstName: 'Test',
    payerLastName: 'Payer',
    payerEmail: 'payer@example.test',
    addressLine1: '23 Example Street',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    smsConsent: false,
    emailConsent: false,
  });
  await operations.simulateVendor(cc, { action: 'assessment', id });
  await operations.execute(cc, { action: 'assessment', id, complexity: 'GREEN' });
  await operations.execute(cc, {
    action: 'quote',
    id,
    tier: 'RN',
    weeklyHours: 8,
    capCents: 1_440_000,
  });
  await operations.execute(cc, { action: 'send', id });
  const envelope = (await operations.getEpisode(cc, id)).agreements[0]!.envelopeId!;
  h.fakes.eSignature.simulateSigned(envelope);
  await operations.syncCommercialEnvelope(h.system(), envelope);
  const activate = { action: 'activate', id } as const;
  await expect(operations.execute(cc, activate)).rejects.toThrow(/retainer not funded/);
  expect(await data.points.find({ partnerId: org })).toEqual([]);
  await operations.simulateVendor(cc, {
    action: 'fund',
    id,
    amountCents: 1_440_000,
    reference: randomUUID(),
  });

  const failing = {
    ...cc,
    repos: {
      ...cc.repos,
      operations: {
        ...data,
        partners: {
          ...data.partners,
          update: async () => {
            throw new Error('Injected tier write failure');
          },
        },
      },
    },
  };
  await expect(operations.execute(failing, activate)).rejects.toThrow(
    /injected tier write failure/i,
  );
  expect(await data.points.find({ partnerId: org })).toEqual([]);
  expect((await operations.getEpisode(cc, id)).stage).toBe('CONTRACTED');
  expect(await partners.referralDetail(ctx, referral.code)).toMatchObject({
    milestone: 'CONTRACTED',
    outcome: 'PENDING',
  });

  const attempts = await Promise.allSettled([
    operations.execute(cc, activate),
    operations.execute(cc, activate),
  ]);
  expect(attempts.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  for (const action of ['pause', 'resume', 'close'] as const)
    await operations.execute(cc, { action, id });
  expect(await partners.dashboard(ctx)).toMatchObject({ points: 50, tier: 'PREFERRED' });
  expect(await partners.referralDetail(ctx, referral.code)).toMatchObject({
    milestone: 'CARE_STARTED',
    outcome: 'ADMITTED',
  });
  expect(await data.points.find({ partnerId: org })).toEqual([
    expect.objectContaining({ reason: 'CARE_STARTED', points: 50 }),
  ]);
  expect(await data.partners.find({ id: org })).toMatchObject([{ tier: 'PREFERRED' }]);
}, 60_000);

it('requires partner MFA and revokes sessions when the organization is deactivated', async () => {
  const { h, exec, organization, contact } = await setup();
  const org = await organization('Clinic');
  const { email } = await contact(org, 'suspended');
  const ctx = { ...exec, principal: { kind: 'anonymous' } as const };
  const limits = createAuthLimits({ perIp: 100, perEmail: 100 });
  const credentials = { email, password: DEV_PASSWORD };
  await expect(signIn(ctx, 'family', credentials, limits)).rejects.toThrow();
  await expect(signIn(ctx, 'portal', credentials, limits)).rejects.toThrow();
  const pending = await signIn(ctx, 'partner', credentials, limits);
  expect(pending.next).toBe('MFA_ENROL');
  expect(await resolveSession(ctx, 'partner', pending.token)).toBeNull();
  const enrollment = await startMfaEnrolment(ctx, 'partner', pending.token);
  const { session } = await verifyMfa(
    ctx,
    'partner',
    pending.token,
    totpCode(enrollment.secret, h.app.deps.now()),
    limits,
  );
  expect(await resolveSession(ctx, 'partner', session.token)).toMatchObject({ kind: 'partner' });
  expect(await resolveSession(ctx, 'family', session.token)).toBeNull();
  await partners.manage(exec, { action: 'setActive', partnerId: org, active: false });
  expect(await resolveSession(ctx, 'partner', session.token)).toBeNull();
  await expect(signIn(ctx, 'partner', credentials, limits)).rejects.toThrow();
  await partners.manage(exec, { action: 'setActive', partnerId: org, active: true });
  expect(await resolveSession(ctx, 'partner', session.token)).toBeNull();
}, 60_000);
