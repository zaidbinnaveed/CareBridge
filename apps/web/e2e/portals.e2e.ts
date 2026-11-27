import { expect, test } from '@playwright/test';

// M0 smoke test: every portal route renders its placeholder.
const PORTALS = [
  { path: '/nurse', heading: 'Nursing Professional Portal' },
  { path: '/ops', heading: 'Operations Portal' },
  { path: '/admin', heading: 'Admin / Management Portal' },
  { path: '/family', heading: 'Patient / Family Portal' },
  { path: '/partner', heading: 'Referral Partner Portal' },
];

for (const { path, heading } of PORTALS) {
  test(`M0 portal placeholder renders at ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  });
}

test('M0 home page links to every portal', async ({ page }) => {
  await page.goto('/');
  for (const { path } of PORTALS) {
    await expect(page.locator(`a[href="${path}"]`)).toBeVisible();
  }
});
