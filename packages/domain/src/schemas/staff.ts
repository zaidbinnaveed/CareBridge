/** Inputs for /api/staff/* (the minimal Phase 1 staff surface). */
import { z } from 'zod';
import { credentialType, isoDateTime, localDate, reason, roleTier } from './common.ts';

export const verifyCredentialSchema = z
  .strictObject({
    decision: z.enum(['VERIFY', 'REJECT']),
    rejectionReason: reason.optional(),
  })
  .refine((v) => v.decision === 'VERIFY' || v.rejectionReason !== undefined, {
    message: 'a rejection needs a reason',
    path: ['rejectionReason'],
  });

export const verifyTaxFormsSchema = verifyCredentialSchema;

/** Executive decisions on a nurse's stage (force hold / inactive, lift, reactivate). */
export const nurseStageActionSchema = z.strictObject({
  action: z.enum(['EXEC_HOLD', 'EXEC_INACTIVATE', 'EXEC_LIFT_HOLD', 'EXEC_REACTIVATE']),
  reason,
  reverify: z.array(credentialType).max(4).optional(),
});

/** BR-6 is enforced by the domain rule; the schema only checks shapes. */
export const createShiftSchema = z.strictObject({
  episodeId: z.uuid(),
  roleTier,
  startsAt: isoDateTime,
  endsAt: isoDateTime,
  replacementRequired: z.boolean().default(false),
});

export const assignShiftSchema = z.strictObject({
  nurseId: z.uuid(),
  /** BR-13 is a soft warning: staff re-submit with this set after seeing it. */
  acknowledgeFatigueWarning: z.boolean().default(false),
  /**
   * Owner decision 2026-11-28: a Care Coordinator may assign a HIGHER-tier
   * nurse than the shift needs, with this reason (audited). Never a lower tier.
   */
  tierOverrideReason: reason.optional(),
});

export const approvalDecisionSchema = z.strictObject({
  step: z.enum(['CLINICAL_EXEC', 'OPS_EXEC', 'CC_FINAL']),
  decision: z.enum(['APPROVED', 'RETURNED', 'REJECTED']),
  note: z.string().trim().max(500).optional(),
});

export const geoExceptionReviewSchema = z.strictObject({
  decision: z.enum(['APPROVED', 'REJECTED']),
});

export const documentationFlagSchema = z.strictObject({ complete: z.boolean() });

export const payoutRunSchema = z.strictObject({
  /** Any date inside the Mon-Sun period to run. */
  periodContaining: localDate,
});

export const staffChannelMessageSchema = z.strictObject({
  body: z.string().trim().min(1).max(2000),
  acknowledgeWarning: z.boolean().default(false),
});

export type CreateShiftInput = z.infer<typeof createShiftSchema>;
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;
export type NurseStageActionInput = z.infer<typeof nurseStageActionSchema>;
