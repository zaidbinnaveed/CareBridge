/**
 * Background-check vendor (credential type BACKGROUND). Only the outcome
 * status and dates cross into the platform; the vendor's report stays with the
 * vendor and is reviewed there.
 */
import { IntegrationError, idSequence, systemClock, type Clock } from './support.ts';

export type BackgroundCheckStatus = 'PENDING' | 'CLEAR' | 'CONSIDER' | 'CANCELLED';

export interface BackgroundCheck {
  readonly checkId: string;
  readonly status: BackgroundCheckStatus;
  readonly requestedAt: Date;
  readonly completedAt: Date | null;
}

export interface BackgroundCheckProvider {
  requestCheck(input: {
    readonly nurseId: string;
    readonly legalName: string;
    readonly email: string;
  }): Promise<BackgroundCheck>;
  getCheck(checkId: string): Promise<BackgroundCheck>;
}

export class FakeBackgroundCheck implements BackgroundCheckProvider {
  readonly #checks = new Map<string, BackgroundCheck>();
  readonly #nextId = idSequence('fake-bgc');
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
  }

  async requestCheck(): Promise<BackgroundCheck> {
    const check: BackgroundCheck = {
      checkId: this.#nextId(),
      status: 'PENDING',
      requestedAt: this.#clock(),
      completedAt: null,
    };
    this.#checks.set(check.checkId, check);
    return check;
  }

  async getCheck(checkId: string): Promise<BackgroundCheck> {
    const c = this.#checks.get(checkId);
    if (!c) throw new IntegrationError('NOT_FOUND', `background check ${checkId} not found`);
    return c;
  }

  // --- fake controls -------------------------------------------------------

  simulateResult(checkId: string, status: Exclude<BackgroundCheckStatus, 'PENDING'>): void {
    const c = this.#checks.get(checkId);
    if (!c) throw new IntegrationError('NOT_FOUND', `background check ${checkId} not found`);
    if (c.status !== 'PENDING')
      throw new IntegrationError('INVALID_STATE', `${checkId} is ${c.status}`);
    this.#checks.set(checkId, { ...c, status, completedAt: this.#clock() });
  }
}
