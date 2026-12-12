import { z } from 'zod';
import { email, newPassword } from './auth.ts';
import { phone } from './common.ts';

const name = z.string().trim().min(1).max(120);
const initial = z
  .string()
  .trim()
  .normalize()
  .regex(/^\p{L}$/u, 'Enter one letter');

export const partnerReferralInput = z
  .strictObject({
    submissionId: z.uuid(),
    firstInitial: initial,
    lastInitial: initial,
    postalCode: z.string().trim().min(1).max(16),
    contactName: name,
    contactPhone: phone.optional(),
    contactEmail: email.optional(),
  })
  .refine((referral) => Boolean(referral.contactPhone || referral.contactEmail), {
    path: ['contactPhone'],
    message: 'Provide a phone number or email',
  });

export const partnerManagementInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name }),
  z.strictObject({
    action: z.literal('provision'),
    partnerId: z.uuid(),
    firstName: name,
    lastName: name,
    email,
    password: newPassword,
  }),
  z.strictObject({ action: z.literal('setActive'), partnerId: z.uuid(), active: z.boolean() }),
]);

export type PartnerReferralInput = z.infer<typeof partnerReferralInput>;
export type PartnerManagementInput = z.infer<typeof partnerManagementInput>;
