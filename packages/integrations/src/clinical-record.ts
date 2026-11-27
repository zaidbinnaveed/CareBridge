/**
 * Clinical record system (vendor unknown; master plan assumption 10).
 *
 * PRIVACY BOUNDARY: the platform receives only booleans and timestamps:
 * documentation complete (per shift), care plan created and questionnaire
 * completed (per episode). This interface has no method or field that could
 * carry clinical content, and a real adapter must map the vendor response
 * through `toFlag` so nothing else crosses the boundary.
 */
import { IntegrationError, systemClock, type Clock } from './support.ts';

export interface ClinicalFlag {
  readonly value: boolean;
  readonly at: Date | null;
}

export interface ClinicalRecordSystem {
  /** BR-11: documentation complete for one shift (external reference = our shift ID). */
  getDocumentationStatus(shiftId: string): Promise<ClinicalFlag>;
  getCarePlanStatus(episodeId: string): Promise<ClinicalFlag>;
  getQuestionnaireStatus(episodeId: string): Promise<ClinicalFlag>;
}

/**
 * Builds a flag from untrusted vendor data, keeping ONLY a boolean and a
 * timestamp. Anything else in the vendor payload is discarded.
 */
export function toFlag(value: unknown, at: unknown): ClinicalFlag {
  if (typeof value !== 'boolean')
    throw new IntegrationError('BAD_FLAG', 'flag value must be boolean');
  if (at !== null && at !== undefined && !(at instanceof Date)) {
    throw new IntegrationError('BAD_FLAG', 'flag timestamp must be a Date or null');
  }
  return { value, at: value ? ((at as Date | null | undefined) ?? null) : null };
}

/** In-memory fake: every flag starts false; the dev page / tests flip them. */
export class FakeClinicalRecordSystem implements ClinicalRecordSystem {
  readonly #documentation = new Map<string, ClinicalFlag>();
  readonly #carePlan = new Map<string, ClinicalFlag>();
  readonly #questionnaire = new Map<string, ClinicalFlag>();
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
  }

  async getDocumentationStatus(shiftId: string) {
    return this.#documentation.get(shiftId) ?? { value: false, at: null };
  }

  async getCarePlanStatus(episodeId: string) {
    return this.#carePlan.get(episodeId) ?? { value: false, at: null };
  }

  async getQuestionnaireStatus(episodeId: string) {
    return this.#questionnaire.get(episodeId) ?? { value: false, at: null };
  }

  // --- fake controls -------------------------------------------------------

  setDocumentationComplete(shiftId: string, complete = true): void {
    this.#documentation.set(shiftId, toFlag(complete, this.#clock()));
  }

  setCarePlanCreated(episodeId: string, created = true): void {
    this.#carePlan.set(episodeId, toFlag(created, this.#clock()));
  }

  setQuestionnaireCompleted(episodeId: string, completed = true): void {
    this.#questionnaire.set(episodeId, toFlag(completed, this.#clock()));
  }
}
