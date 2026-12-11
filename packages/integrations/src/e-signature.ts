/**
 * E-signature (N-1.5, N-1.6, family agreements, change orders).
 * The platform stores only the envelope ID, status and signed-at time.
 */
import type { EnvelopeStatus } from '@carebridge/domain';
import { IntegrationError, idSequence, systemClock, type Clock } from './support.ts';

export type SignableDocumentKind =
  'CONTRACTOR_AGREEMENT' | 'PRIVACY_ACKNOWLEDGEMENT' | 'FAMILY_AGREEMENT' | 'CHANGE_ORDER';

export interface CreateEnvelopeInput {
  readonly kind: SignableDocumentKind;
  readonly documentVersion: string;
  readonly signer: { readonly name: string; readonly email: string };
  /** Where the signer returns after signing. */
  readonly returnUrl: string;
}

export interface EnvelopeInfo {
  readonly envelopeId: string;
  readonly status: EnvelopeStatus;
  readonly sentAt: Date | null;
  readonly signedAt: Date | null;
}

export interface ESignatureProvider {
  createEnvelope(input: CreateEnvelopeInput): Promise<{ envelopeId: string; signingUrl: string }>;
  getEnvelope(envelopeId: string): Promise<EnvelopeInfo>;
  voidEnvelope(envelopeId: string, reason: string): Promise<void>;
}

/** In-memory fake. Control methods simulate the signer's actions. */
export class FakeESignature implements ESignatureProvider {
  readonly #envelopes = new Map<string, EnvelopeInfo & { input: CreateEnvelopeInput }>();
  readonly #nextId = idSequence('fake-env');
  readonly #clock: Clock;
  readonly #commercialId: () => string;
  readonly #signingBaseUrl: string;

  constructor(
    clock: Clock = systemClock,
    signingBaseUrl = 'https://esign.fake.test/sign',
    commercialId = idSequence('fake-commercial'),
  ) {
    this.#commercialId = commercialId;
    this.#clock = clock;
    this.#signingBaseUrl = signingBaseUrl.endsWith('/')
      ? signingBaseUrl.slice(0, -1)
      : signingBaseUrl;
  }

  async createEnvelope(input: CreateEnvelopeInput) {
    const commercial = input.kind === 'FAMILY_AGREEMENT' || input.kind === 'CHANGE_ORDER';
    const envelopeId = commercial ? this.#commercialId() : this.#nextId();
    this.#envelopes.set(envelopeId, {
      envelopeId,
      status: 'SENT',
      sentAt: this.#clock(),
      signedAt: null,
      input,
    });
    return { envelopeId, signingUrl: `${this.#signingBaseUrl}/${envelopeId}` };
  }

  async getEnvelope(envelopeId: string): Promise<EnvelopeInfo> {
    const e = this.#get(envelopeId);
    return { envelopeId: e.envelopeId, status: e.status, sentAt: e.sentAt, signedAt: e.signedAt };
  }

  async voidEnvelope(envelopeId: string): Promise<void> {
    const e = this.#get(envelopeId);
    if (e.status === 'SIGNED')
      throw new IntegrationError('ALREADY_SIGNED', `${envelopeId} is already signed`);
    this.#envelopes.set(envelopeId, { ...e, status: 'VOIDED' });
  }

  // --- fake controls (tests and the dev-only page) -------------------------

  restoreCommercialEnvelope(
    envelope: EnvelopeInfo & { kind: 'FAMILY_AGREEMENT' | 'CHANGE_ORDER'; documentVersion: string },
  ): void {
    if (this.#envelopes.has(envelope.envelopeId)) return;
    const { kind, documentVersion, ...info } = envelope;
    this.#envelopes.set(info.envelopeId, {
      ...info,
      input: {
        kind,
        documentVersion,
        signer: { name: 'Fictional family payer', email: 'payer@example.test' },
        returnUrl: 'https://esign.fake.test',
      },
    });
  }

  /** What the fake signing page shows (never the document body: fakes hold none). */
  describe(envelopeId: string): {
    kind: SignableDocumentKind;
    documentVersion: string;
    signer: string;
    status: EnvelopeStatus;
  } {
    const e = this.#get(envelopeId);
    return {
      kind: e.input.kind,
      documentVersion: e.input.documentVersion,
      signer: e.input.signer.name,
      status: e.status,
    };
  }

  simulateViewed(envelopeId: string): void {
    this.#transition(envelopeId, 'VIEWED');
  }

  simulateSigned(envelopeId: string): void {
    this.#transition(envelopeId, 'SIGNED');
  }

  simulateDeclined(envelopeId: string): void {
    this.#transition(envelopeId, 'DECLINED');
  }

  #transition(envelopeId: string, status: 'VIEWED' | 'SIGNED' | 'DECLINED') {
    const e = this.#get(envelopeId);
    if (e.status !== 'SENT' && e.status !== 'VIEWED') {
      throw new IntegrationError('INVALID_STATE', `${envelopeId} is ${e.status}`);
    }
    this.#envelopes.set(envelopeId, {
      ...e,
      status,
      signedAt: status === 'SIGNED' ? this.#clock() : e.signedAt,
    });
  }

  #get(envelopeId: string) {
    const e = this.#envelopes.get(envelopeId);
    if (!e) throw new IntegrationError('NOT_FOUND', `envelope ${envelopeId} not found`);
    return e;
  }
}
