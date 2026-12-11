import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { staffPrincipal } from '../context.ts';
import { createHarness, TEST_STORAGE } from '../test/harness.ts';
import * as operations from './operations.ts';

async function discover() {
  const h = await createHarness();
  const ma = h.staff('MEDICAL_ASSISTANT');
  const cc = h.staff('CARE_COORDINATOR');
  const lead = await operations.execute(ma, {
    action: 'createLead',
    source: 'PARTNER',
    contactName: 'Fictional Payer',
    contactEmail: 'payer@example.test',
    postalCode: '10001',
  });
  const input = {
    action: 'intake',
    id: lead.id,
    coordinatorId: h.staffId('CARE_COORDINATOR'),
    firstName: 'New',
    lastName: 'Member',
    payerFirstName: 'Fictional',
    payerLastName: 'Payer',
    payerEmail: 'payer@example.test',
    addressLine1: '23 Example Street',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    emailConsent: false,
    smsConsent: false,
  } as const;
  await expect(operations.execute(ma, input)).rejects.toThrow(/record the callback/i);
  await operations.execute(ma, { action: 'contact', id: lead.id });
  const { id } = await operations.execute(ma, input);
  return { h, ma, cc, lead, id };
}

it('runs Lead to Active through authentic role scopes, fake vendors and signed commercial snapshots', async () => {
  const { h, ma, cc, lead, id } = await discover();
  const other = { ...cc, principal: staffPrincipal(randomUUID(), ['CARE_COORDINATOR']) };
  await expect(operations.getEpisode(ma, id)).rejects.toThrow(/quote.view/);
  await expect(operations.getEpisode(other, id)).rejects.toThrow(/quote.view/);
  expect(await operations.listLeads(ma)).toEqual([]);
  const [row] = (await operations.listLeads(cc)).filter((leadRow) => leadRow.id === lead.id);
  expect(row).toMatchObject({ referralCode: expect.stringMatching(/^REF-2026-/), episodeId: id });
  const post = (input: Parameters<typeof operations.execute>[1]) => operations.execute(cc, input);
  const quote = { action: 'quote', id, tier: 'RN', weeklyHours: 40, capCents: 8_000_000 } as const;
  await expect(post(quote)).rejects.toThrow(/assessment/);
  await expect(post({ action: 'assessment', id, complexity: 'GREEN' })).rejects.toThrow(/pending/);
  await operations.simulateVendor(cc, { action: 'assessment', id });
  await post({ action: 'assessment', id, complexity: 'GREEN' });
  await post({ ...quote, weeklyHours: 38 });
  await post(quote);
  await post({ action: 'send', id });
  await expect(post(quote)).rejects.toThrow(/freezes/);
  const [pending] = (await operations.getEpisode(cc, id)).agreements;
  const envelope = pending!.envelopeId!;
  h.app.deps.fakes!.eSignature.simulateSigned(envelope);
  await operations.syncCommercialEnvelope(h.system(), envelope);
  await operations.syncCommercialEnvelope(h.system(), envelope);
  await expect(post({ action: 'activate', id })).rejects.toThrow(/retainer not funded/);
  const payment = { action: 'fund', id, amountCents: 7_200_000, reference: randomUUID() } as const;
  await Promise.all([
    operations.simulateVendor(cc, payment),
    operations.simulateVendor(cc, payment),
  ]);
  const funded = await operations.getEpisode(cc, id);
  expect(funded.funding).toMatchObject({
    paymentMethodVerified: true,
    retainerBalanceCents: 7_200_000,
  });
  await post({ action: 'activate', id });
  await post({ ...quote, action: 'changeOrder', tier: 'LPN' });
  const proposed = await operations.getEpisode(cc, id);
  expect(proposed).toMatchObject({ stage: 'ACTIVE', rateSheet: { lines: { tier: 'RN' } } });
  const [order] = proposed.changeOrders;
  h.app.deps.fakes!.eSignature.simulateSigned(order!.envelopeId!);
  await operations.syncCommercialEnvelope(h.system(), order!.envelopeId!);
  const amended = await operations.getEpisode(cc, id);
  expect(amended).toMatchObject({
    rateSheet: { lines: { tier: 'LPN' } },
    nte: { capCents: 8_000_000 },
  });
  if (TEST_STORAGE === 'postgres') {
    const data = h.app.deps.repos.operations;
    await expect(data.sheets.update(proposed.rateSheet!.id, { lockedAt: null })).rejects.toThrow(
      /check constraint violated/,
    );
  }
  await post({ action: 'pause', id });
  await post({ action: 'resume', id });
  await post({ action: 'close', id });
  expect((await operations.getEpisode(cc, id)).stage).toBe('CLOSED');
  expect(await h.app.deps.repos.operations.referrals.find({ leadId: lead.id })).toMatchObject([
    { milestone: 'CARE_STARTED' },
  ]);
}, 60_000);

it('requires a new quote after a declined agreement and rejects a mismatched deposit retry', async () => {
  const { h, cc, id } = await discover();
  const apply = (input: Parameters<typeof operations.execute>[1]) => operations.execute(cc, input);
  await operations.simulateVendor(cc, { action: 'assessment', id });
  await apply({ action: 'assessment', id, complexity: 'GREEN' });
  const quote = { action: 'quote', id, tier: 'RN', weeklyHours: 8, capCents: 2_000_000 } as const;
  await apply(quote);
  await apply({ action: 'send', id });
  const declined = (await operations.getEpisode(cc, id)).agreements[0]!.envelopeId!;
  h.fakes.eSignature.simulateDeclined(declined);
  await operations.syncCommercialEnvelope(h.system(), declined);
  expect((await operations.getEpisode(cc, id)).stage).toBe('QUOTED');
  await expect(apply({ action: 'send', id })).rejects.toThrow(/draft quotation/);
  await apply(quote);
  await apply({ action: 'send', id });
  const next = (await operations.getEpisode(cc, id)).agreements.find(
    (agreement) => agreement.status === 'SENT',
  )!.envelopeId!;
  h.fakes.eSignature.simulateSigned(next);
  await operations.syncCommercialEnvelope(h.system(), next);
  const payment = { action: 'fund', id, reference: randomUUID(), amountCents: 1_440_000 } as const;
  await operations.simulateVendor(cc, payment);
  await expect(
    operations.simulateVendor(cc, { ...payment, amountCents: 1_500_000 }),
  ).rejects.toThrow(/different deposit/);
  expect((await operations.getEpisode(cc, id)).funding.retainerBalanceCents).toBe(1_440_000);
}, 60_000);
