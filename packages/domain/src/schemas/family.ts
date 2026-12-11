import { z } from 'zod';
import { MAX_COMMERCIAL_CENTS } from '../rules/operations.ts';
import { newPassword } from './auth.ts';

export const familyEpisodeId = z.uuid();
const id = z.uuid();
const amountCents = z.number().int().positive().max(MAX_COMMERCIAL_CENTS);

export const familyCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('deposit'), amountCents, reference: id }),
  z.strictObject({ action: z.literal('respond'), requestId: id, accept: z.boolean() }),
]);

export const familyStaffCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('provision'), password: newPassword }),
  z.strictObject({ action: z.literal('requestIncrease'), amountCents }),
]);

export type FamilyCommand = z.infer<typeof familyCommand>;
export type FamilyStaffCommand = z.infer<typeof familyStaffCommand>;
