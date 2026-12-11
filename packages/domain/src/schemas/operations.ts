import { z } from 'zod';
import {
  COMPLEXITY_BANDS,
  LEAD_SOURCES,
  MAX_COMMERCIAL_CENTS,
  SERVICE_TIERS,
} from '../rules/operations.ts';

const short = z.string().trim().min(1).max(120);
const id = z.uuid();
const email = z.email().max(254);
const money = z.number().int().positive().max(MAX_COMMERCIAL_CENTS);

export const operationsCommand = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('createLead'),
      source: z.enum(LEAD_SOURCES),
      postalCode: short.max(16),
      contactName: short,
      contactPhone: short.max(40).optional(),
      contactEmail: email.optional(),
    })
    .refine(
      (lead) => Boolean(lead.contactEmail || lead.contactPhone),
      'Provide a phone number or email',
    ),
  z.object({ action: z.literal('contact'), id }),
  z.object({
    action: z.literal('closeLead'),
    id,
    reason: z.enum(['OUTSIDE_SERVICE_AREA', 'WITHDREW', 'OTHER']),
  }),
  z.object({
    action: z.literal('intake'),
    id,
    coordinatorId: id,
    firstName: short,
    lastName: short,
    payerFirstName: short,
    payerLastName: short,
    payerEmail: email,
    addressLine1: short,
    city: short,
    region: short,
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    smsConsent: z.boolean(),
    emailConsent: z.boolean(),
  }),
  z.object({ action: z.literal('assessment'), id, complexity: z.enum(COMPLEXITY_BANDS) }),
  z.object({
    action: z.enum(['quote', 'changeOrder']),
    id,
    tier: z.enum(SERVICE_TIERS),
    weeklyHours: z.number().int().min(1).max(168),
    capCents: money,
  }),
  z.object({ action: z.enum(['send', 'activate', 'pause', 'resume', 'close']), id }),
]);

export const operationsFakeCommand = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assessment'), id }),
  z.object({ action: z.literal('carePlan'), id }),
  z.object({ action: z.literal('fund'), id, amountCents: money, reference: id }),
]);

export type OperationsCommand = z.infer<typeof operationsCommand>;
export type OperationsFakeCommand = z.infer<typeof operationsFakeCommand>;
