import { expect, test } from '@playwright/test';
import { SITE_A, assignedShift, at, browserAs, newBenchNurse, open } from '../support/world';

/**
 * Acceptance criterion 4 (N-4.2, N-4.4, BR-8): clock-out is blocked until the
 * checklist is done and, when required, the relief nurse has clocked in.
 */
test('AC-4 clock-out is blocked until the checklist is done and the relief nurse has clocked in', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const nurse = await newBenchNurse(info);
  const relief = await newBenchNurse(info, { tier: 'LPN' });
  const shift = await assignedShift(info, nurse, {
    startInMin: 2 + Math.floor(Math.random() * 10),
    replacementRequired: true,
  });
  // The relief shift on the same episode starts exactly when this one ends (handover).
  const reliefShift = await assignedShift(info, relief, { startsAt: shift.endsAt, tier: 'LPN' });

  const ctx = await browserAs(browser, info, 'nurse', nurse.email, { geolocation: SITE_A });
  const page = await ctx.newPage();
  await open(page, `/nurse/shifts/${shift.id}/clock`);
  await page.getByRole('button', { name: 'Clock in now' }).click();
  await expect(page.getByText('You are clocked in.')).toBeVisible();

  // Near the end of the shift (test clock), clock-out is refused for three reasons.
  await ctx.setExtraHTTPHeaders(at(new Date(new Date(shift.endsAt).getTime() - 5 * 60_000)));
  await open(page, `/nurse/shifts/${shift.id}/clock`);
  await page.getByRole('button', { name: 'Clock out now' }).click();
  const refusal = page.getByRole('alert').filter({ hasText: 'Clock-out refused' });
  await expect(refusal.getByText('Finish the shift checklist first.')).toBeVisible();
  await expect(refusal.getByText('The relief nurse has not clocked in yet.')).toBeVisible();
  await expect(
    refusal.getByText('Tick the handover item once you have handed over.'),
  ).toBeVisible();

  // Checklist done; still blocked until the relief nurse clocks in.
  await open(page, `/nurse/shifts/${shift.id}`);
  for (const label of [
    'Arrived and checked in with the household',
    'Walk-through: exits, hazards, emergency contacts',
  ]) {
    await page.getByRole('button', { name: `Mark done: ${label}` }).click();
    await expect(page.getByRole('button', { name: `Mark done: ${label}` })).toHaveCount(0);
  }
  await open(page, `/nurse/shifts/${shift.id}/clock`);
  await page.getByRole('button', { name: 'Clock out now' }).click();
  await expect(page.getByText('The relief nurse has not clocked in yet.')).toBeVisible();
  await expect(page.getByText('Finish the shift checklist first.')).toHaveCount(0);

  // The relief nurse clocks in at the start of their shift.
  const r = await relief.api.post(`/api/nurse/shifts/${reliefShift.id}/clock-in`, {
    data: { position: { lat: SITE_A.latitude, lng: SITE_A.longitude, accuracyM: 6 } },
    headers: at(new Date(new Date(reliefShift.startsAt).getTime() - 5 * 60_000)),
  });
  expect(r.status(), await r.text()).toBe(200);

  await open(page, `/nurse/shifts/${shift.id}`);
  await expect(page.getByText('Clocked in', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mark done: Handover to relief nurse completed' }).click();
  await expect(page.getByRole('button', { name: /Mark done/ })).toHaveCount(0);
  await open(page, `/nurse/shifts/${shift.id}/clock`);
  await page.getByRole('button', { name: 'Clock out now' }).click();
  await expect(page.getByText('You are clocked out.')).toBeVisible();
  await ctx.close();
});
