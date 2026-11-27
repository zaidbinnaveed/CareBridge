/**
 * Payout rail (contractor payments, M7). Submissions are idempotent on our
 * payout ID so a retried job can never pay twice. Currency is passed in
 * explicitly (PKR vs USD is an open question).
 */
import { IntegrationError, idSequence, systemClock, type Clock } from './support.ts';

export type RailPaymentStatus = 'SUBMITTED' | 'PAID' | 'FAILED';

export interface SubmitPayoutInput {
  /** Our Payout.id; also the idempotency key. */
  readonly payoutId: string;
  /** Opaque payee reference held by the rail (never bank details in our DB). */
  readonly payeeReference: string;
  readonly amountCents: number;
  /** ISO 4217 code. */
  readonly currency: string;
}

export interface RailPayment {
  readonly railReference: string;
  readonly payoutId: string;
  readonly status: RailPaymentStatus;
  readonly amountCents: number;
  readonly currency: string;
  readonly settledAt: Date | null;
  readonly failureReason: string | null;
}

export interface PayoutRail {
  submit(input: SubmitPayoutInput): Promise<RailPayment>;
  getPayment(railReference: string): Promise<RailPayment>;
}

export class FakePayoutRail implements PayoutRail {
  readonly #byReference = new Map<string, RailPayment>();
  readonly #byPayoutId = new Map<string, string>();
  readonly #nextRef = idSequence('fake-rail');
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
  }

  async submit(input: SubmitPayoutInput): Promise<RailPayment> {
    if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
      throw new IntegrationError('BAD_AMOUNT', 'amountCents must be a positive integer');
    }
    if (!/^[A-Z]{3}$/.test(input.currency)) {
      throw new IntegrationError('BAD_CURRENCY', 'currency must be an ISO 4217 code');
    }
    const existing = this.#byPayoutId.get(input.payoutId);
    if (existing) {
      const prior = this.#byReference.get(existing) as RailPayment;
      if (prior.amountCents !== input.amountCents || prior.currency !== input.currency) {
        throw new IntegrationError(
          'IDEMPOTENCY_CONFLICT',
          `payout ${input.payoutId} resubmitted with different amount`,
        );
      }
      return prior;
    }
    const payment: RailPayment = {
      railReference: this.#nextRef(),
      payoutId: input.payoutId,
      status: 'SUBMITTED',
      amountCents: input.amountCents,
      currency: input.currency,
      settledAt: null,
      failureReason: null,
    };
    this.#byReference.set(payment.railReference, payment);
    this.#byPayoutId.set(input.payoutId, payment.railReference);
    return payment;
  }

  async getPayment(railReference: string): Promise<RailPayment> {
    const p = this.#byReference.get(railReference);
    if (!p) throw new IntegrationError('NOT_FOUND', `rail payment ${railReference} not found`);
    return p;
  }

  // --- fake controls -------------------------------------------------------

  simulateSettled(railReference: string): void {
    this.#settle(railReference, { status: 'PAID', settledAt: this.#clock(), failureReason: null });
  }

  simulateFailed(railReference: string, reason: string): void {
    this.#settle(railReference, { status: 'FAILED', settledAt: null, failureReason: reason });
  }

  #settle(ref: string, patch: Pick<RailPayment, 'status' | 'settledAt' | 'failureReason'>) {
    const p = this.#byReference.get(ref);
    if (!p) throw new IntegrationError('NOT_FOUND', `rail payment ${ref} not found`);
    if (p.status !== 'SUBMITTED')
      throw new IntegrationError('INVALID_STATE', `${ref} is ${p.status}`);
    this.#byReference.set(ref, { ...p, ...patch });
  }
}
