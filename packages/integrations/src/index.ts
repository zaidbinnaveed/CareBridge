// @carebridge/integrations: one interface per external vendor, each with a
// fake implementation. Phase 1 runs entirely on fakes; real adapters arrive
// with go-live hardening (Phase 6). No vendor SDKs are installed.
import { FakeBackgroundCheck, type BackgroundCheckProvider } from './background-check.ts';
import { FakeClinicalRecordSystem, type ClinicalRecordSystem } from './clinical-record.ts';
import { FakeESignature, type ESignatureProvider } from './e-signature.ts';
import { FakeFileStorage, type FileStorage } from './file-storage.ts';
import { ConsentGuardedMessenger, FakeMessaging, type EmailSender } from './messaging.ts';
import { FakePayoutRail, type PayoutRail } from './payout-rail.ts';
import { FakeRetainerPaymentProcessor, type RetainerPaymentProcessor } from './retainer.ts';
import { systemClock, type Clock } from './support.ts';

export * from './background-check.ts';
export * from './clinical-record.ts';
export * from './e-signature.ts';
export * from './file-storage.ts';
export * from './messaging.ts';
export * from './payout-rail.ts';
export * from './support.ts';
export * from './retainer.ts';

export interface Integrations {
  readonly eSignature: ESignatureProvider;
  readonly clinicalRecord: ClinicalRecordSystem;
  readonly retainerPayment: RetainerPaymentProcessor;
  readonly payoutRail: PayoutRail;
  readonly messenger: ConsentGuardedMessenger;
  readonly fileStorage: FileStorage;
  readonly backgroundCheck: BackgroundCheckProvider;
}

export interface FakeIntegrationsOptions {
  /** Where the fake e-signature sends signers (an in-app fake signing page). */
  readonly signingBaseUrl?: string;
  readonly commercialEnvelopeId?: () => string;
  readonly emailSender?: EmailSender;
}

export type FakeIntegrations = ReturnType<typeof createFakeIntegrations>;

/** The fakes, with direct access to their control methods for tests and the dev page. */
export function createFakeIntegrations(
  clock: Clock = systemClock,
  options: FakeIntegrationsOptions = {},
) {
  const messaging = new FakeMessaging(clock);
  const fakes = {
    eSignature: new FakeESignature(clock, options.signingBaseUrl, options.commercialEnvelopeId),
    clinicalRecord: new FakeClinicalRecordSystem(clock),
    retainerPayment: new FakeRetainerPaymentProcessor(),
    payoutRail: new FakePayoutRail(clock),
    messaging,
    fileStorage: new FakeFileStorage(clock),
    backgroundCheck: new FakeBackgroundCheck(clock),
  };
  const integrations: Integrations = {
    eSignature: fakes.eSignature,
    clinicalRecord: fakes.clinicalRecord,
    retainerPayment: fakes.retainerPayment,
    payoutRail: fakes.payoutRail,
    messenger: new ConsentGuardedMessenger(messaging, options.emailSender ?? messaging),
    fileStorage: fakes.fileStorage,
    backgroundCheck: fakes.backgroundCheck,
  };
  return { integrations, fakes };
}
