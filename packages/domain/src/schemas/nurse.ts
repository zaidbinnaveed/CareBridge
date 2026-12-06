/** Inputs for /api/nurse/* (N-1 to N-6). */
import { z } from 'zod';
import { email, newPassword, totpCode } from './auth.ts';
import {
  MAX_UPLOAD_BYTES,
  credentialType,
  hhmm,
  localDate,
  operationalText,
  phone,
  position,
  reason,
  surchargeTag,
  uploadMimeType,
} from './common.ts';

/** N-1.3: weekly availability, day of week (1 = Monday ... 7 = Sunday) x time window. */
export const availabilityWindow = z
  .strictObject({ day: z.number().int().min(1).max(7), from: hhmm, to: hhmm })
  .refine((w) => w.from < w.to, { message: 'window must end after it starts', path: ['to'] });

export const updateMeSchema = z
  .strictObject({
    phone: phone.optional(),
    /** N-1.3: an email change is held as pending until the new address is verified. */
    email: email.optional(),
    availability: z.array(availabilityWindow).max(28).optional(),
    emailConsent: z.boolean().optional(),
    smsConsent: z.boolean().optional(),
    /** Owner decision 2026-11-28: changing the email always needs a fresh MFA code. */
    mfaCode: totpCode.optional(),
  })
  .refine(({ mfaCode: _code, ...fields }) => Object.values(fields).some((x) => x !== undefined), {
    message: 'nothing to update',
  });

/** Owner decision 2026-11-28: the current password AND a fresh MFA code. */
export const changePasswordSchema = z
  .strictObject({ currentPassword: z.string().min(1).max(200), newPassword, code: totpCode })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'choose a different password',
    path: ['newPassword'],
  });

const fileMeta = {
  mimeType: uploadMimeType,
  sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES, 'files must be 10 MB or smaller'),
  filename: z.string().trim().min(1).max(200),
};

/** N-2.2: metadata sent with a document upload (the file itself is multipart). */
export const credentialUploadSchema = z
  .strictObject({ type: credentialType, issuedOn: localDate, expiresOn: localDate, ...fileMeta })
  .refine((v) => v.issuedOn < v.expiresOn, {
    message: 'expiry must be after the issue date',
    path: ['expiresOn'],
  });

/** N-2.5: one file of the tax-form package. */
export const taxFormUploadSchema = z.strictObject(fileMeta);

export const shiftRangeSchema = z.enum(['upcoming', 'past', 'all']);

/** N-4.1 / N-4.3. */
export const clockSchema = z.strictObject({ position });
/** N-4.5. */
export const geoExceptionRequestSchema = z.strictObject({
  kind: z.enum(['IN', 'OUT']),
  position,
  reason,
});

/** N-3.5: operational handoff notes and channel messages (soft clinical warning). */
export const channelMessageSchema = z.strictObject({
  body: operationalText(2000),
  /** The author saw the clinical-keyword warning and chose to post anyway. */
  acknowledgeWarning: z.boolean().default(false),
});

/** N-5.1. */
export const createTimesheetSchema = z.strictObject({ shiftId: z.uuid() });
/** N-5.1 / N-5.4: the nurse marks hours clinical or non-clinical. */
export const updateTimesheetSchema = z
  .strictObject({
    clinicalMinutes: z
      .number()
      .int()
      .min(0)
      .max(16 * 60),
    nonClinicalMinutes: z
      .number()
      .int()
      .min(0)
      .max(16 * 60),
    surchargeTags: z.array(surchargeTag).max(2).optional(),
  })
  .refine((v) => v.clinicalMinutes + v.nonClinicalMinutes <= 16 * 60, {
    message: 'more than 16 hours in one shift',
  });

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type CredentialUploadInput = z.infer<typeof credentialUploadSchema>;
export type TaxFormUploadInput = z.infer<typeof taxFormUploadSchema>;
export type GeoExceptionRequestInput = z.infer<typeof geoExceptionRequestSchema>;
export type UpdateTimesheetInput = z.infer<typeof updateTimesheetSchema>;

export const nurseTagsSchema = z.strictObject({
  zoneId: z.uuid().nullable(),
  languages: z.array(z.string().trim().min(1).max(40)).max(12),
});
export type NurseTagsInput = z.infer<typeof nurseTagsSchema>;
