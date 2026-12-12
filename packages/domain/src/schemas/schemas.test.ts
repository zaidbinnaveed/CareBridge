import { describe, expect, it } from 'vitest';
import { clinicalKeywordsInIdentifier } from '../privacy/clinical-keywords.ts';
import * as schemas from './index.ts';
import {
  channelMessageSchema,
  clockSchema,
  createShiftSchema,
  credentialUploadSchema,
  nurseSignUpSchema,
  signInSchema,
  updateMeSchema,
  updateTimesheetSchema,
  verifyCredentialSchema,
} from './index.ts';

const pos = { lat: 40.75, lng: -73.99, accuracyM: 12 };

describe('shared input schemas', () => {
  it('reject unknown keys, so clinical fields can never be smuggled into a write', () => {
    expect(updateMeSchema.safeParse({ phone: '+1 555 0101', diagnosis: 'x' }).success).toBe(false);
    expect(
      updateTimesheetSchema.safeParse({ clinicalMinutes: 60, nonClinicalMinutes: 0, vitals: 'x' })
        .success,
    ).toBe(false);
    expect(clockSchema.safeParse({ position: pos, notes: 'x' }).success).toBe(false);
  });

  it('no exported schema is named after clinical content', () => {
    for (const name of Object.keys(schemas)) {
      expect(clinicalKeywordsInIdentifier(name), name).toEqual([]);
    }
  });

  it('normalise email addresses to lower case', () => {
    const r = signInSchema.parse({ email: '  Nurse@Example.TEST ', password: 'x' });
    expect(r.email).toBe('nurse@example.test');
  });

  it('N-2.2: only PDF, JPG and PNG up to 10 MB, expiry after issue', () => {
    const ok = {
      type: 'CPR',
      issuedOn: '2026-01-01',
      expiresOn: '2028-01-01',
      mimeType: 'application/pdf',
      sizeBytes: 1000,
      filename: 'cpr.pdf',
    };
    expect(credentialUploadSchema.safeParse(ok).success).toBe(true);
    expect(credentialUploadSchema.safeParse({ ...ok, mimeType: 'image/gif' }).success).toBe(false);
    expect(
      credentialUploadSchema.safeParse({ ...ok, sizeBytes: 10 * 1024 * 1024 + 1 }).success,
    ).toBe(false);
    expect(credentialUploadSchema.safeParse({ ...ok, expiresOn: '2025-01-01' }).success).toBe(
      false,
    );
  });

  it('N-1.3: availability windows must be well formed', () => {
    expect(
      updateMeSchema.safeParse({ availability: [{ day: 1, from: '08:00', to: '17:00' }] }).success,
    ).toBe(true);
    expect(
      updateMeSchema.safeParse({ availability: [{ day: 8, from: '08:00', to: '17:00' }] }).success,
    ).toBe(false);
    expect(
      updateMeSchema.safeParse({ availability: [{ day: 1, from: '17:00', to: '08:00' }] }).success,
    ).toBe(false);
    expect(updateMeSchema.safeParse({}).success).toBe(false);
  });

  it('sign-up requires eight characters, an uppercase letter, a digit, and a special character', () => {
    const base = {
      legalName: 'Nina Nurse',
      email: 'nina@nurse.test',
      phone: '+1 555 0199',
      roleTier: 'RN',
    };
    for (const password of ['Nurse9!', 'nurses9!', 'Nursesx!', 'Nurses99']) {
      expect(nurseSignUpSchema.safeParse({ ...base, password }).success).toBe(false);
    }
    expect(nurseSignUpSchema.safeParse({ ...base, password: 'Nurses9!' }).success).toBe(true);
  });

  it('timesheet minutes stay within one 16 h shift', () => {
    expect(
      updateTimesheetSchema.safeParse({ clinicalMinutes: 600, nonClinicalMinutes: 400 }).success,
    ).toBe(false);
  });

  it('a credential rejection needs a reason', () => {
    expect(verifyCredentialSchema.safeParse({ decision: 'REJECT' }).success).toBe(false);
    expect(
      verifyCredentialSchema.safeParse({ decision: 'REJECT', rejectionReason: 'blurry scan' })
        .success,
    ).toBe(true);
  });

  it('shift times need an explicit UTC offset', () => {
    const base = {
      episodeId: '0190a0b0-0000-7000-8000-000000000001',
      roleTier: 'RN',
      endsAt: '2026-12-01T17:00:00Z',
    };
    expect(createShiftSchema.safeParse({ ...base, startsAt: '2026-12-01T09:00:00Z' }).success).toBe(
      true,
    );
    expect(createShiftSchema.safeParse({ ...base, startsAt: '2026-12-01T09:00:00' }).success).toBe(
      false,
    );
  });

  it('channel messages default to not acknowledging the clinical warning', () => {
    expect(channelMessageSchema.parse({ body: 'Side door code changed' }).acknowledgeWarning).toBe(
      false,
    );
  });
});
