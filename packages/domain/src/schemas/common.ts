/**
 * Shared Zod input schemas (master plan: "Zod schemas shared by API and
 * forms"). Route handlers parse request bodies with these; the nurse and
 * staff screens reuse them for client-side validation.
 *
 * Every object schema is STRICT: unknown keys are rejected, so a client can
 * never smuggle extra (for example clinical) fields into a write.
 */
import { z } from 'zod';
import { CREDENTIAL_TYPES, HOURS_TYPES, NURSE_ROLE_TIERS } from '../enums.ts';

export const isoDateTime = z.iso.datetime({ offset: true });
/** Calendar date YYYY-MM-DD. */
export const localDate = z.iso.date();
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'expected HH:MM (24 h)');
/** Free text that is operational only; length-limited, trimmed, never empty. */
export const operationalText = (max: number) => z.string().trim().min(1).max(max);
export const reason = operationalText(500);

export const credentialType = z.enum(CREDENTIAL_TYPES);
export const roleTier = z.enum(NURSE_ROLE_TIERS);
export const hoursType = z.enum(HOURS_TYPES);
export const surchargeTag = z.enum(['HOLIDAY', 'RUSH']);

/** N-2.2: accepted upload types and the 10 MB limit (also a database CHECK). */
export const UPLOAD_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const uploadMimeType = z.enum(UPLOAD_MIME_TYPES);

/** A device position from the browser Geolocation API. */
export const position = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().nonnegative().max(100_000),
});
export type PositionInput = z.infer<typeof position>;

export const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9 ()-]{7,20}$/, 'enter a phone number');
