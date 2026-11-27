/** Shared helpers for fake adapters. */

/** Injectable clock so fakes (and tests) control time. */
export type Clock = () => Date;
export const systemClock: Clock = () => new Date();

/** Deterministic IDs: `${prefix}-0001`, `${prefix}-0002`, ... */
export function idSequence(prefix: string): () => string {
  let n = 0;
  return () => `${prefix}-${String(++n).padStart(4, '0')}`;
}

export class IntegrationError extends Error {
  override readonly name = 'IntegrationError';
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
