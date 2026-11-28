import { z } from 'zod';
import { phone, roleTier } from './common.ts';

export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
/** At least 12 characters; length beats composition rules (NIST SP 800-63B). */
export const newPassword = z.string().min(12, 'use at least 12 characters').max(200);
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
  displayName: z.string().trim().min(1).max(60),
  email,
  phone,
  roleTier,
  password: newPassword,
  /** Privacy boundary #7: recorded consent for alert emails / SMS. */
  emailConsent: z.boolean().default(false),
  smsConsent: z.boolean().default(false),
});

export type SignInInput = z.infer<typeof signInSchema>;
export type NurseSignUpInput = z.infer<typeof nurseSignUpSchema>;
