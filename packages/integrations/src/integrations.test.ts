import { clinicalKeywordsInIdentifier } from '@carebridge/domain';
import { describe, expect, it } from 'vitest';
import {
  ConsentGuardedMessenger,
  FakeMessaging,
  IntegrationError,
  MAX_SIGNED_URL_SECONDS,
  createFakeIntegrations,
  toFlag,
} from './index.ts';

function testClock(start = '2027-03-10T09:00:00Z') {
  let now = new Date(start).getTime();
  const clock = () => new Date(now);
  const advance = (seconds: number) => {
    now += seconds * 1000;
  };
  return { clock, advance };
}

describe('e-signature fake (N-1.5, N-1.6)', () => {
  it('creates an envelope, then the signer signs it', async () => {
    const { clock } = testClock();
    const { integrations, fakes } = createFakeIntegrations(clock);
    const { envelopeId, signingUrl } = await integrations.eSignature.createEnvelope({
      kind: 'CONTRACTOR_AGREEMENT',
      documentVersion: 'contractor-v1',
      signer: { name: 'Bella Bench', email: 'bella@nurse.test' },
      returnUrl: 'https://app.test/nurse/onboarding',
    });
    expect(envelopeId).toBe('fake-env-0001');
    expect(signingUrl).toContain(envelopeId);
    expect(await integrations.eSignature.getEnvelope(envelopeId)).toMatchObject({
      status: 'SENT',
      signedAt: null,
    });

    fakes.eSignature.simulateSigned(envelopeId);
    expect(await integrations.eSignature.getEnvelope(envelopeId)).toEqual({
      envelopeId,
      status: 'SIGNED',
      sentAt: clock(),
      signedAt: clock(),
    });
  });

  it('a signed envelope cannot be voided or signed again', async () => {
    const { integrations, fakes } = createFakeIntegrations(testClock().clock);
    const { envelopeId } = await integrations.eSignature.createEnvelope({
      kind: 'PRIVACY_ACKNOWLEDGEMENT',
      documentVersion: 'privacy-v1',
      signer: { name: 'X', email: 'x@nurse.test' },
      returnUrl: 'https://app.test',
    });
    fakes.eSignature.simulateSigned(envelopeId);
    await expect(integrations.eSignature.voidEnvelope(envelopeId, 'test')).rejects.toThrow(
      IntegrationError,
    );
    expect(() => fakes.eSignature.simulateSigned(envelopeId)).toThrow(/SIGNED/);
  });

  it('unknown envelopes are errors', async () => {
    const { integrations } = createFakeIntegrations();
    await expect(integrations.eSignature.getEnvelope('nope')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('clinical record system fake: flags only (privacy boundary #1, BR-11)', () => {
  it('documentation flag starts false and is flipped by the dev control', async () => {
    const { clock } = testClock();
    const { integrations, fakes } = createFakeIntegrations(clock);
    expect(await integrations.clinicalRecord.getDocumentationStatus('s-1')).toEqual({
      value: false,
      at: null,
    });
    fakes.clinicalRecord.setDocumentationComplete('s-1');
    expect(await integrations.clinicalRecord.getDocumentationStatus('s-1')).toEqual({
      value: true,
      at: clock(),
    });
    expect(await integrations.clinicalRecord.getDocumentationStatus('s-2')).toEqual({
      value: false,
      at: null,
    });
  });

  it('care plan and questionnaire flags are independent per episode', async () => {
    const { integrations, fakes } = createFakeIntegrations(testClock().clock);
    fakes.clinicalRecord.setCarePlanCreated('ep-1');
    expect((await integrations.clinicalRecord.getCarePlanStatus('ep-1')).value).toBe(true);
    expect((await integrations.clinicalRecord.getQuestionnaireStatus('ep-1')).value).toBe(false);
  });

  it('toFlag keeps only a boolean and a timestamp from vendor data', () => {
    const vendorPayload = {
      complete: true,
      completedAt: new Date('2027-03-10T10:00:00Z'),
      diagnosis: 'must never cross the boundary',
      notes: 'must never cross the boundary',
    };
    const flag = toFlag(vendorPayload.complete, vendorPayload.completedAt);
    expect(Object.keys(flag).sort()).toEqual(['at', 'value']);
    expect(JSON.stringify(flag)).not.toContain('boundary');
    expect(() => toFlag('yes', null)).toThrow(IntegrationError);
    expect(() => toFlag(true, '2027-03-10')).toThrow(IntegrationError);
    expect(toFlag(false, new Date())).toEqual({ value: false, at: null });
  });

  it('flag field names contain no clinical vocabulary', () => {
    for (const key of Object.keys(toFlag(true, null))) {
      expect(clinicalKeywordsInIdentifier(key)).toEqual([]);
    }
  });
});

describe('payout rail fake (M7)', () => {
  const input = {
    payoutId: 'p-1',
    payeeReference: 'payee-1',
    amountCents: 66_000,
    currency: 'USD',
  };

  it('submits, then settles', async () => {
    const { clock } = testClock();
    const { integrations, fakes } = createFakeIntegrations(clock);
    const payment = await integrations.payoutRail.submit(input);
    expect(payment).toMatchObject({ railReference: 'fake-rail-0001', status: 'SUBMITTED' });
    fakes.payoutRail.simulateSettled(payment.railReference);
    expect(await integrations.payoutRail.getPayment(payment.railReference)).toMatchObject({
      status: 'PAID',
      settledAt: clock(),
    });
  });

  it('is idempotent on payout ID: a retried submission never pays twice', async () => {
    const { integrations } = createFakeIntegrations();
    const first = await integrations.payoutRail.submit(input);
    const second = await integrations.payoutRail.submit(input);
    expect(second.railReference).toBe(first.railReference);
    await expect(
      integrations.payoutRail.submit({ ...input, amountCents: 1 }),
    ).rejects.toMatchObject({
      code: 'IDEMPOTENCY_CONFLICT',
    });
  });

  it('rejects bad amounts and currencies, and records failures with a reason', async () => {
    const { integrations, fakes } = createFakeIntegrations();
    await expect(
      integrations.payoutRail.submit({ ...input, amountCents: 0 }),
    ).rejects.toMatchObject({ code: 'BAD_AMOUNT' });
    await expect(
      integrations.payoutRail.submit({ ...input, amountCents: 10.5 }),
    ).rejects.toMatchObject({ code: 'BAD_AMOUNT' });
    await expect(
      integrations.payoutRail.submit({ ...input, currency: 'usd' }),
    ).rejects.toMatchObject({ code: 'BAD_CURRENCY' });
    const p = await integrations.payoutRail.submit({ ...input, payoutId: 'p-2' });
    fakes.payoutRail.simulateFailed(p.railReference, 'account closed');
    expect(await integrations.payoutRail.getPayment(p.railReference)).toMatchObject({
      status: 'FAILED',
      failureReason: 'account closed',
    });
  });
});

describe('messaging: consent before messaging (privacy boundary #7)', () => {
  it('sends SMS and email only with the matching consent flag', async () => {
    const outbox = new FakeMessaging(testClock().clock);
    const messenger = new ConsentGuardedMessenger(outbox, outbox);
    const smsOnly = { smsConsent: true, emailConsent: false };

    expect(await messenger.sms({ to: '+1-555-0101', body: 'Shift reminder' }, smsOnly)).toEqual({
      sent: true,
      messageId: 'fake-msg-0001',
    });
    expect(
      await messenger.email({ to: 'a@family.test', subject: 'Hi', text: 'Hi' }, smsOnly),
    ).toEqual({
      sent: false,
      reason: 'NO_CONSENT',
    });
    expect(
      await messenger.sms(
        { to: '+1-555-0101', body: 'x' },
        { smsConsent: false, emailConsent: true },
      ),
    ).toEqual({
      sent: false,
      reason: 'NO_CONSENT',
    });
    expect(outbox.smsOutbox).toHaveLength(1);
    expect(outbox.emailOutbox).toHaveLength(0);
  });

  it('the fake bundle wires the consent guard in front of the fake outbox', async () => {
    const { integrations, fakes } = createFakeIntegrations();
    await integrations.messenger.email(
      { to: 'a@family.test', subject: 's', text: 't' },
      { smsConsent: false, emailConsent: false },
    );
    expect(fakes.messaging.emailOutbox).toHaveLength(0);
  });
});

describe('file storage fake: private objects, short-lived signed URLs (privacy boundary #6)', () => {
  const body = new Uint8Array([1, 2, 3]);

  it('stores privately and serves only via a signed URL until it expires', async () => {
    const { clock, advance } = testClock();
    const { integrations, fakes } = createFakeIntegrations(clock);
    await integrations.fileStorage.putObject({
      key: 'credentials/n-1/cpr.pdf',
      body,
      contentType: 'application/pdf',
    });
    expect(await integrations.fileStorage.headObject('credentials/n-1/cpr.pdf')).toEqual({
      key: 'credentials/n-1/cpr.pdf',
      contentType: 'application/pdf',
      sizeBytes: 3,
    });

    const { url, expiresAt } =
      await integrations.fileStorage.getSignedUrl('credentials/n-1/cpr.pdf');
    expect(expiresAt.getTime() - clock().getTime()).toBe(300_000);
    expect(fakes.fileStorage.readSignedUrl(url)).toEqual(body);
    advance(301);
    expect(fakes.fileStorage.readSignedUrl(url)).toBeNull();
  });

  it('caps signed URL lifetime and rejects unsafe keys', async () => {
    const { integrations } = createFakeIntegrations();
    await integrations.fileStorage.putObject({
      key: 'a.pdf',
      body,
      contentType: 'application/pdf',
    });
    await expect(
      integrations.fileStorage.getSignedUrl('a.pdf', {
        expiresInSeconds: MAX_SIGNED_URL_SECONDS + 1,
      }),
    ).rejects.toMatchObject({ code: 'BAD_EXPIRY' });
    await expect(
      integrations.fileStorage.putObject({ key: '../etc/passwd', body, contentType: 'text/plain' }),
    ).rejects.toMatchObject({ code: 'BAD_KEY' });
  });

  it('deleted objects are gone', async () => {
    const { integrations } = createFakeIntegrations();
    await integrations.fileStorage.putObject({ key: 'b.png', body, contentType: 'image/png' });
    await integrations.fileStorage.deleteObject('b.png');
    expect(await integrations.fileStorage.headObject('b.png')).toBeNull();
    await expect(integrations.fileStorage.getSignedUrl('b.png')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('background check fake', () => {
  it('starts pending and completes once with an outcome only', async () => {
    const { clock } = testClock();
    const { integrations, fakes } = createFakeIntegrations(clock);
    const check = await integrations.backgroundCheck.requestCheck({
      nurseId: 'n-1',
      legalName: 'Bella Bench',
      email: 'bella@nurse.test',
    });
    expect(check).toEqual({
      checkId: 'fake-bgc-0001',
      status: 'PENDING',
      requestedAt: clock(),
      completedAt: null,
    });
    fakes.backgroundCheck.simulateResult(check.checkId, 'CLEAR');
    const done = await integrations.backgroundCheck.getCheck(check.checkId);
    expect(Object.keys(done).sort()).toEqual(['checkId', 'completedAt', 'requestedAt', 'status']);
    expect(done.status).toBe('CLEAR');
    expect(() => fakes.backgroundCheck.simulateResult(check.checkId, 'CONSIDER')).toThrow(/CLEAR/);
  });
});
