/**
 * Credential expiry and alerts: BR-3, BR-14, N-2.1, N-2.3.
 *
 * All dates are calendar dates in the business time zone (SystemSetting
 * `business.timeZone`), passed in by the caller. A credential is expired ON
 * its expiry date ("a credential reaching its expiry date").
 */
import {
  CREDENTIAL_TYPES,
  type CredentialStatus,
  type CredentialType,
  type NurseStage,
} from '../enums.ts';
import { daysBetween, localDateInZone, type LocalDate } from '../time.ts';

export interface CredentialFacts {
  readonly id?: string;
  readonly type: CredentialType;
  readonly status: CredentialStatus;
  readonly expiresOn?: LocalDate | null;
  readonly verifiedAt?: Date | null;
}

/** Verified and still in date (EXPIRING is verified but close to expiry). */
export function isValidCredentialStatus(status: CredentialStatus): boolean {
  return status === 'VERIFIED' || status === 'EXPIRING';
}

/** True when every one of the four credential types has a valid (verified) record. */
export function allFourCredentialsValid(credentials: readonly CredentialFacts[]): boolean {
  return CREDENTIAL_TYPES.every((type) =>
    credentials.some((c) => c.type === type && isValidCredentialStatus(c.status)),
  );
}

/** Whole days from today (business time zone) until `expiresOn`; 0 = expires today. */
export function daysUntilExpiry(expiresOn: LocalDate, now: Date, timeZone: string): number {
  return daysBetween(localDateInZone(now, timeZone), expiresOn);
}

/**
 * The status a credential should have today. Only verified credentials age:
 * within `expiringWindowDays` they become EXPIRING, and on the expiry date EXPIRED.
 * The window defaults to the largest alert threshold (60 days).
 */
export function effectiveCredentialStatus(
  credential: CredentialFacts,
  now: Date,
  timeZone: string,
  expiringWindowDays = 60,
): CredentialStatus {
  if (!isValidCredentialStatus(credential.status) || !credential.expiresOn)
    return credential.status;
  const days = daysUntilExpiry(credential.expiresOn, now, timeZone);
  if (days <= 0) return 'EXPIRED';
  if (days <= expiringWindowDays) return 'EXPIRING';
  return 'VERIFIED';
}

export interface SentAlert {
  readonly threshold: number;
  /** The expiry date the alert was about; a renewed credential alerts again. */
  readonly expiresOn: LocalDate;
}

export interface AlertDecision {
  /** Thresholds to record as handled now (each exactly once per expiry date). */
  readonly record: number[];
  /** The one threshold to notify about (the most urgent), or null. */
  readonly notify: number | null;
}

/**
 * BR-14 / N-2.3: alerts at 60, 30 and 14 days before expiry, once per credential
 * per threshold. If the nightly job missed days and several thresholds are
 * crossed at once, all are recorded but only the most urgent is sent.
 */
export function credentialAlertsDue(
  credential: CredentialFacts,
  alreadySent: readonly SentAlert[],
  now: Date,
  timeZone: string,
  thresholds: readonly number[] = [60, 30, 14],
): AlertDecision {
  const { expiresOn } = credential;
  if (!expiresOn || !isValidCredentialStatus(credential.status))
    return { record: [], notify: null };
  const days = daysUntilExpiry(expiresOn, now, timeZone);
  if (days <= 0) return { record: [], notify: null };
  const sent = new Set(
    alreadySent.filter((a) => a.expiresOn === expiresOn).map((a) => a.threshold),
  );
  const record = [...thresholds].sort((a, b) => b - a).filter((t) => days <= t && !sent.has(t));
  return { record, notify: record.length > 0 ? Math.min(...record) : null };
}

export interface NightlyReview {
  /** Credentials whose stored status must change today. */
  readonly statusUpdates: { readonly credentialId: string; readonly to: CredentialStatus }[];
  /** BR-3: a Bench Approved nurse with an expired credential moves to Bench Hold. */
  readonly moveToBenchHold: boolean;
  /** BR-3: create a credential-impact Task when the nurse is moved to Bench Hold. */
  readonly createCredentialImpactTask: boolean;
}

/**
 * BR-3 nightly job decision for one nurse. Nurses not yet on the bench get
 * their credential statuses updated but no stage change (they cannot advance
 * until re-verified anyway).
 */
export function nightlyCredentialReview(
  nurse: { readonly stage: NurseStage },
  credentials: readonly (CredentialFacts & { readonly id: string })[],
  now: Date,
  timeZone: string,
  expiringWindowDays = 60,
): NightlyReview {
  const statusUpdates = credentials.flatMap((c) => {
    const to = effectiveCredentialStatus(c, now, timeZone, expiringWindowDays);
    return to === c.status ? [] : [{ credentialId: c.id, to }];
  });
  const anyExpired = credentials.some(
    (c) => effectiveCredentialStatus(c, now, timeZone, expiringWindowDays) === 'EXPIRED',
  );
  const moveToBenchHold = anyExpired && nurse.stage === 'BENCH_APPROVED';
  return { statusUpdates, moveToBenchHold, createCredentialImpactTask: moveToBenchHold };
}
