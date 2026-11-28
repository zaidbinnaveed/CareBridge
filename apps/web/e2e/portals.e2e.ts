import { expect, test } from '@playwright/test';

// Portal entry points: the three Phase 1 portals ask for sign-in; the later
// phases still show their placeholders.
const SIGN_IN = [
  { path: '/nurse', url: /\/nurse\/sign-in$/, heading: 'Sign in' },
  { path: '/ops', url: /\/ops\/sign-in$/, heading: 'Staff sign-in' },
  { path: '/admin', url: /\/admin\/sign-in$/, heading: 'Staff sign-in' },
];
const PLACEHOLDERS = [
  { path: '/family', heading: 'Patient / Family Portal' },
  { path: '/partner', heading: 'Referral Partner Portal' },
];

for (const { path, url, heading } of SIGN_IN) {
  test(`N-1.1 ${path} requires sign-in`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(url);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  });
}

for (const { path, heading } of PLACEHOLDERS) {
  test(`M0 portal placeholder renders at ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  });
}

test('M0 home page links to every portal', async ({ page }) => {
  await page.goto('/');
  for (const path of ['/nurse', '/ops', '/admin', '/family', '/partner']) {
    await expect(page.locator(`a[href="${path}"]`)).toBeVisible();
  }
});
