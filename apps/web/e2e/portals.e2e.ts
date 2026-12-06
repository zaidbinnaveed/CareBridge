import { expect, test } from '@playwright/test';
import { STAFF, apiAs, browserAs, newBenchNurse, open } from './support/world';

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

test('nurses can find sign-up on the homepage and from sign-in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign up as a nurse' }).click();
  await expect(page).toHaveURL(/\/nurse\/sign-up$/);
  await expect(page.getByRole('heading', { name: 'Apply as a nurse' })).toBeVisible();
  await page.getByRole('link', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/\/nurse\/sign-in$/);
  await page.getByRole('link', { name: 'Sign up as a nurse' }).click();
  await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();
});

test('the homepage has a favicon and a replayable product preview', async ({ page }) => {
  await page.goto('/');
  expect((await page.request.get('/favicon.ico')).ok()).toBe(true);
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /favicon\.ico/);
  await page.getByRole('link', { name: 'See the nurse portal' }).click();
  await page.getByRole('button', { name: 'Shifts', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your next shift', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Replay motion' }).click();
  await expect(page.locator('.care-demo-card')).toHaveCSS('animation-name', 'care-card-enter');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.care-demo-card')).toHaveCSS('animation-name', 'none');
});

test('executives can filter the roster by declared and unbooked availability', async ({
  browser,
}, info) => {
  const nurse = await newBenchNurse(info);
  const account = await apiAs(info, 'nurse', nurse.email);
  const staff = await browserAs(browser, info, 'staff', STAFF.opsExec);
  try {
    const response = await account.patch('/api/nurse/me', {
      data: { availability: [{ day: 1, from: '09:00', to: '17:00' }] },
    });
    expect(response.ok()).toBe(true);
    const page = await staff.newPage();
    await page.setExtraHTTPHeaders({ 'x-carebridge-test-now': '2026-12-07T05:00:00Z' });
    await open(page, '/admin');
    const link = page.getByRole('link', {
      name: `Open ${nurse.displayName} Tester`,
      exact: true,
    });
    await expect(page.getByRole('listitem').filter({ has: link })).toContainText('Available now');
    await page.getByRole('link', { name: 'Show available nurses' }).click();
    await expect(page).toHaveURL(/available=1/);
    await expect(link).toBeVisible();
    await expect(page.getByRole('link', { name: 'Audit log' })).toHaveCount(0);
  } finally {
    await staff.close();
    await account.dispose();
  }
});

test('staff sign-in explains how to get a provisioned account', async ({ page }) => {
  for (const portal of ['admin', 'ops']) {
    await page.goto(`/${portal}/sign-in`);
    await page.getByRole('link', { name: 'How to get staff access' }).click();
    await expect(page).toHaveURL(`/${portal}/sign-up`);
    await expect(page.getByRole('heading', { name: 'Get staff access' })).toBeVisible();
    await expect(page.getByText(/Ask your CareBridge administrator/)).toBeVisible();
    await page.getByRole('link', { name: 'Go to staff sign-in' }).click();
    await expect(page).toHaveURL(`/${portal}/sign-in`);
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
  }
});
