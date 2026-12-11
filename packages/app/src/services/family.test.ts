import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { contextFor } from '../app.ts';
import {
  createAuthLimits,
  resolveSession,
  signIn,
  startMfaEnrolment,
  verifyMfa,
} from '../auth/service.ts';
import { totpCode } from '../auth/totp.ts';
import { familyPrincipal } from '../context.ts';
import { createHarness, DAY, type Harness } from '../test/harness.ts';
import * as channel from './channel.ts';
import * as family from './family.ts';
import * as operations from './operations.ts';

const password = 'fictional family password';

async function quotedEpisode(h: Harness, label: string) {
  const cc = h.staff('CARE_COORDINATOR');
  const email = label.toLowerCase() + '@household.test';
  const lead = await operations.execute(cc, {
    action: 'createLead',
    source: 'PHONE',
    contactName: label,
    contactEmail: email,
    postalCode: '10001',
  });
  await operations.execute(cc, { action: 'contact', id: lead.id });
  const { id } = await operations.execute(cc, {
    action: 'intake',
    id: lead.id,
    coordinatorId: h.staffId('CARE_COORDINATOR'),
    firstName: label,
    lastName: 'Example',
    payerFirstName: label,
    payerLastName: 'Payer',
    payerEmail: email,
    addressLine1: '52 Example Lane',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    emailConsent: false,
    smsConsent: false,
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
  return {
    id,
    email,
    envelopeId: (await operations.getEpisode(cc, id)).agreements[0]!.envelopeId!,
  };
}

async function provision(h: Harness, id: string, email: string) {
  await h.audited(() =>
    family.staffExecute(h.staff('CARE_COORDINATOR'), id, { action: 'provision', password }),
  );
  const account = await h.deps.repos.portalAccounts.findByEmail(email);
  const view = await h.deps.repos.episodes.get(id);
  return contextFor(h.deps, familyPrincipal(view!.episode.householdId, account!.id));
}

it('binds authentication and all family records to one household and keeps messages out of the handoff', async () => {
  const h = await createHarness();
  const a = await quotedEpisode(h, 'First');
  const b = await quotedEpisode(h, 'Second');
  const cc = h.staff('CARE_COORDINATOR');
  await expect(
    family.staffExecute(h.staff('OPS_EXEC'), a.id, { action: 'provision', password }),
  ).rejects.toMatchObject({ status: 403 });
  const familyA = await provision(h, a.id, a.email);
  const familyB = await provision(h, b.id, b.email);
  const anon = contextFor(h.deps, { kind: 'anonymous' });
  const limits = createAuthLimits();
  await expect(signIn(anon, 'portal', { email: a.email, password }, limits)).rejects.toMatchObject({
    status: 401,
  });
  const pending = await signIn(anon, 'family', { email: a.email, password }, limits);
  expect(await resolveSession(anon, 'family', pending.token)).toBeNull();
  await expect(startMfaEnrolment(anon, 'portal', pending.token)).rejects.toMatchObject({
    status: 401,
  });
  const { secret } = await startMfaEnrolment(anon, 'family', pending.token);
  const code = totpCode(secret, h.now);
  await expect(
    verifyMfa(anon, 'family', pending.token, code, limits, { rememberDevice: true }),
  ).rejects.toMatchObject({ status: 422 });
  const { session } = await verifyMfa(anon, 'family', pending.token, code, limits);
  expect(await resolveSession(anon, 'family', session.token)).toEqual(familyA.principal);
  expect(await resolveSession(anon, 'portal', session.token)).toBeNull();

  expect((await family.listEngagements(familyA)).map((row) => row.id)).toEqual([a.id]);
  expect((await family.listEngagements(familyB)).map((row) => row.id)).toEqual([b.id]);
  await expect(family.commercialSigningAccess(familyA, b.envelopeId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(family.commercialSigningAccess(cc, a.envelopeId)).rejects.toMatchObject({
    status: 404,
  });
  await expect(family.getEngagement(familyB, a.id)).rejects.toMatchObject({ status: 404 });
  await expect(
    channel.postFamilyMessage(familyB, a.id, {
      body: 'Other household',
      acknowledgeWarning: false,
    }),
  ).rejects.toMatchObject({ status: 404 });
  await expect(
    channel.postFamilyMessage(familyA, a.id, {
      body: 'A question about medication',
      acknowledgeWarning: false,
    }),
  ).rejects.toMatchObject({ code: 'CLINICAL_KEYWORD_WARNING' });
  await channel.postFamilyMessage(familyA, a.id, {
    body: 'A question about medication',
    acknowledgeWarning: true,
  });
  await channel.postToStaffChannel(cc, a.id, {
    body: 'Internal handoff',
    acknowledgeWarning: false,
  });
  expect(await channel.getFamilyMessages(familyA, a.id)).toMatchObject([{ from: 'Family' }]);
  expect((await channel.getStaffChannel(cc, a.id)).messages.map((row) => row.body)).toEqual([
    'Internal handoff',
  ]);
  expect(await channel.getFamilyMessages(familyB, b.id)).toEqual([]);
  expect(await h.tables.audit.all()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        actorType: 'PORTAL_ACCOUNT',
        action: 'channel.clinicalWarning.shown',
      }),
      expect.objectContaining({
        actorType: 'PORTAL_ACCOUNT',
        action: 'channel.message.postedWithClinicalWarning',
      }),
    ]),
  );
});

it('posts a family deposit once and refuses stale or superseded cap decisions without changing signed rates', async () => {
  const h = await createHarness();
  const { id, email, envelopeId } = await quotedEpisode(h, 'Payer');
  const cc = h.staff('CARE_COORDINATOR');
  const payer = await provision(h, id, email);
  const deposit = { action: 'deposit', amountCents: 2_000_000, reference: randomUUID() } as const;
  await expect(family.execute(payer, id, deposit)).rejects.toMatchObject({ status: 422 });
  expect(await family.commercialSigningAccess(payer, envelopeId)).toBe('/family/episodes/' + id);
  h.fakes.eSignature.simulateSigned(envelopeId);
  await operations.syncCommercialEnvelope(h.system('signing'), envelopeId);
  await Promise.all([family.execute(payer, id, deposit), family.execute(payer, id, deposit)]);
  await expect(
    family.execute(payer, id, { ...deposit, amountCents: 2_000_001 }),
  ).rejects.toMatchObject({ status: 409 });
  await operations.execute(cc, { action: 'activate', id });

  const stale = await family.staffExecute(cc, id, {
    action: 'requestIncrease',
    amountCents: 1_500_000,
  });
  if (!('id' in stale)) throw new Error('Missing cap request');
  const next = await family.staffExecute(cc, id, {
    action: 'requestIncrease',
    amountCents: 1_600_000,
  });
  if (!('id' in next)) throw new Error('Missing cap request');
  const decision = { action: 'respond', requestId: next.id, accept: true } as const;
  await expect(
    family.execute(payer, id, { ...decision, requestId: stale.id }),
  ).rejects.toMatchObject({ status: 409 });
  await Promise.all([family.execute(payer, id, decision), family.execute(payer, id, decision)]);
  const engagement = await family.getEngagement(payer, id);
  expect(engagement.nte.capCents).toBe(1_600_000);
  expect(engagement.documents[0]?.terms?.capCents).toBe(1_440_000);
  expect(engagement.wallet?.entries).toHaveLength(1);
  expect(engagement.payments).toHaveLength(1);

  const expiring = await family.staffExecute(cc, id, {
    action: 'requestIncrease',
    amountCents: 1_700_000,
  });
  if (!('id' in expiring)) throw new Error('Missing cap request');
  h.advance(7 * DAY);
  await expect(
    family.execute(payer, id, { ...decision, requestId: expiring.id }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await family.getEngagement(payer, id)).nte.capCents).toBe(1_440_000);

  const beforeOrder = await family.staffExecute(cc, id, {
    action: 'requestIncrease',
    amountCents: 1_650_000,
  });
  if (!('id' in beforeOrder)) throw new Error('Missing cap request');
  await operations.execute(cc, {
    action: 'changeOrder',
    id,
    tier: 'RN',
    weeklyHours: 9,
    capCents: 1_800_000,
  });
  const beforeSigning = await family.getEngagement(payer, id);
  const order = beforeSigning.documents.find((document) => document.title === 'Change order');
  expect(order?.terms?.weeklyHours).toBe(9);
  expect(await family.commercialSigningAccess(payer, order!.signingEnvelopeId!)).toBe(
    '/family/episodes/' + id,
  );
  h.fakes.eSignature.simulateSigned(order!.signingEnvelopeId!);
  await operations.syncCommercialEnvelope(h.system('signing'), order!.signingEnvelopeId!);
  await expect(
    family.execute(payer, id, { ...decision, requestId: beforeOrder.id }),
  ).rejects.toMatchObject({ status: 409 });
  expect((await family.getEngagement(payer, id)).nte.capCents).toBe(1_800_000);
});
