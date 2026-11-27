/**
 * Human-readable record IDs (master plan, "Core domain model"):
 *   Episode of Care  EOC-YYYY-####
 *   Referral         REF-YYYY-####
 *
 * The sequence is zero-padded to at least four digits and may grow beyond
 * that: EOC-2027-0001 ... EOC-2027-9999, EOC-2027-10000, ... There is no cap.
 * The year is the calendar year in the business time zone (SystemSetting
 * `business.timeZone`); see `yearInTimeZone` in time.ts.
 *
 * These pure functions format, parse and validate IDs. Allocating the next
 * sequence number is a database concern (`packages/db`, IdSequence table),
 * done atomically per prefix and year.
 */

export const ID_PREFIXES = { episode: 'EOC', referral: 'REF' } as const;
export type IdKind = keyof typeof ID_PREFIXES;
export type IdPrefix = (typeof ID_PREFIXES)[IdKind];

/** Minimum width of the sequence part. */
export const SEQUENCE_MIN_DIGITS = 4;
const MIN_YEAR = 2000;
const MAX_YEAR = 9999;

export interface ParsedRecordId {
  readonly kind: IdKind;
  readonly year: number;
  readonly sequence: number;
}

const ID_PATTERN = /^(EOC|REF)-(\d{4})-(\d{4,})$/;

function assertYear(year: number): void {
  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(
      `Year must be an integer between ${MIN_YEAR} and ${MAX_YEAR}, got ${year}`,
    );
  }
}

function assertSequence(sequence: number): void {
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new RangeError(`Sequence must be a positive safe integer, got ${sequence}`);
  }
}

export function formatRecordId(kind: IdKind, year: number, sequence: number): string {
  assertYear(year);
  assertSequence(sequence);
  return `${ID_PREFIXES[kind]}-${year}-${String(sequence).padStart(SEQUENCE_MIN_DIGITS, '0')}`;
}

export function formatEpisodeId(year: number, sequence: number): string {
  return formatRecordId('episode', year, sequence);
}

export function formatReferralId(year: number, sequence: number): string {
  return formatRecordId('referral', year, sequence);
}

/**
 * Returns null for anything that is not a well-formed, canonical EOC/REF ID.
 * Canonical means exactly what `formatRecordId` produces, so "EOC-2027-00001"
 * (extra leading zero) is rejected even though it would parse to 1.
 */
export function parseRecordId(id: string): ParsedRecordId | null {
  const match = ID_PATTERN.exec(id);
  if (!match) return null;
  const [, prefix, yearText, seqText] = match as unknown as [string, string, string, string];
  const year = Number(yearText);
  const sequence = Number(seqText);
  if (year < MIN_YEAR || !Number.isSafeInteger(sequence) || sequence < 1) return null;
  const kind: IdKind = prefix === ID_PREFIXES.episode ? 'episode' : 'referral';
  if (formatRecordId(kind, year, sequence) !== id) return null;
  return { kind, year, sequence };
}

export function isEpisodeId(id: string): boolean {
  return parseRecordId(id)?.kind === 'episode';
}

export function isReferralId(id: string): boolean {
  return parseRecordId(id)?.kind === 'referral';
}
