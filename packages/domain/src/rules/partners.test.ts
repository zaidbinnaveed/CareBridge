import { expect, it } from 'vitest';
import { memberInitials, partnerTier, publicInitials, referralOutcome } from './partners.ts';

it.each([
  [0, 'PARTNER'],
  [49, 'PARTNER'],
  [50, 'PREFERRED'],
  [149, 'PREFERRED'],
  [150, 'ELITE'],
  [299, 'ELITE'],
  [300, 'CHAMPION'],
  [450, 'CHAMPION'],
])('uses the master-plan threshold for %i points', (points, tier) => {
  expect(partnerTier(points).id).toBe(tier);
});

it('projects initials and outcomes without transmitting malformed legacy values', () => {
  expect(memberInitials('Élodie', 'حسن')).toBe('É. ح.');
  expect(memberInitials('𐐁lan', 'Smith')).toBe('𐐁. S.');
  expect(memberInitials('123', 'Smith')).toBeNull();
  expect(publicInitials('Full Patient Name')).toBeNull();
  expect(publicInitials('A. B. extra')).toBeNull();
  expect(referralOutcome('QUOTED')).toBe('PENDING');
  expect(referralOutcome('CARE_STARTED')).toBe('ADMITTED');
  expect(referralOutcome('CLOSED_NOT_ADMITTED')).toBe('NOT_ADMITTED');
});
