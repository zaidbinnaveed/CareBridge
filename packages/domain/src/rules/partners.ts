export const PARTNER_TIERS = [
  { id: 'PARTNER', label: 'Partner', minimum: 0 },
  { id: 'PREFERRED', label: 'Preferred', minimum: 50 },
  { id: 'ELITE', label: 'Elite', minimum: 150 },
  { id: 'CHAMPION', label: 'Champion', minimum: 300 },
] as const;

export function partnerTier(points: number) {
  return PARTNER_TIERS.findLast((tier) => points >= tier.minimum) ?? PARTNER_TIERS[0];
}

const twoInitials = /^\p{L}\. \p{L}\.$/u;

export function publicInitials(value: string | null): string | null {
  return value && twoInitials.test(value) ? value : null;
}

export function memberInitials(firstName: string, lastName: string): string | null {
  const [first] = firstName.normalize('NFC');
  const [last] = lastName.normalize('NFC');
  return publicInitials(first + '. ' + last + '.');
}

export const REFERRAL_MILESTONES = {
  SUBMITTED: 'Submitted',
  CONTACTED: 'Contacted',
  ASSESSMENT_SCHEDULED: 'Assessment scheduled',
  QUOTED: 'Agreement sent',
  CONTRACTED: 'Agreement signed',
  CARE_STARTED: 'Care started',
  CLOSED_NOT_ADMITTED: 'Closed',
} as const;

export const REFERRAL_OUTCOMES = {
  PENDING: 'Pending',
  ADMITTED: 'Admitted',
  NOT_ADMITTED: 'Not admitted',
} as const;

export function referralOutcome(
  milestone: keyof typeof REFERRAL_MILESTONES,
): keyof typeof REFERRAL_OUTCOMES {
  if (milestone === 'CARE_STARTED') return 'ADMITTED';
  if (milestone === 'CLOSED_NOT_ADMITTED') return 'NOT_ADMITTED';
  return 'PENDING';
}
