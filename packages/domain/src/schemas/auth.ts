import { z } from 'zod';
import { phone, roleTier } from './common.ts';

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
/** At least 12 characters; length beats composition rules (NIST SP 800-63B). */
export const newPassword = z.string().min(12, 'use at least 12 characters').max(200);
export const SIGNUP_PASSWORD_MIN_LENGTH = 8;
export const SIGNUP_PASSWORD_REQUIREMENTS = [
  {
    id: 'length',
    label: 'At least 8 characters',
    met: (value: string) => value.length >= SIGNUP_PASSWORD_MIN_LENGTH,
  },
  { id: 'uppercase', label: 'An uppercase letter', met: (value: string) => /\p{Lu}/u.test(value) },
  { id: 'number', label: 'A number', met: (value: string) => /[0-9]/.test(value) },
  {
    id: 'special',
    label: 'A special character',
    met: (value: string) => /[\p{P}\p{S}]/u.test(value),
  },
] as const;

const signupPassword = z
  .string()
  .max(200)
  .refine(
    (value) => SIGNUP_PASSWORD_REQUIREMENTS.every(({ met }) => met(value)),
    'Use at least 8 characters with an uppercase letter, a number, and a special character.',
  );
export const totpCode = z.string().regex(/^\d{6}$/, 'enter the 6-digit code');

export const signInSchema = z.strictObject({ email, password: z.string().min(1).max(200) });
export const mfaCodeSchema = z.strictObject({
  code: totpCode,
  /** Nurse portal only: remember MFA on this device (owner decision 2026-11-28). */
  rememberDevice: z.boolean().default(false),
});
export const verifyEmailSchema = z.strictObject({ token: z.string().min(20).max(200) });

/** Applicant self sign-up (acceptance criterion 1: "a new applicant signs up"). */
export const nurseSignUpSchema = z.strictObject({
  legalName: z.string().trim().min(2).max(120),
  /** Accepted for older clients. New profiles use the legal name. */
  displayName: z.string().trim().min(1).max(60).optional(),
  email,
  phone,
  roleTier,
  password: signupPassword,
  /** Privacy boundary #7: recorded consent for alert emails / SMS. */
  emailConsent: z.boolean().default(false),
  smsConsent: z.boolean().default(false),
});

export const googleNurseSignUpSchema = nurseSignUpSchema.omit({ email: true, password: true });
export type GoogleNurseSignUpInput = z.infer<typeof googleNurseSignUpSchema>;

export type SignInInput = z.infer<typeof signInSchema>;
export type NurseSignUpInput = z.infer<typeof nurseSignUpSchema>;
