/** Synthetic processor receipt. Live processor callbacks will use the same payment boundary. */
export interface RetainerPaymentProcessor {
  confirmDeposit(
    reference: string,
    amountCents: number,
  ): Promise<{
    reference: string;
    methodReference: string;
    amountCents: number;
  }>;
}

export class FakeRetainerPaymentProcessor implements RetainerPaymentProcessor {
  async confirmDeposit(reference: string, amountCents: number) {
    return {
      reference: 'fake-deposit-' + reference,
      methodReference: 'fake-method-' + reference,
      amountCents,
    };
  }
}
