import { expect, test } from '@playwright/test';
import { totp } from '../support/totp';
import {
  E2E_PASSWORD,
  assignedShift,
  browserAs,
  newApplicant,
  newBenchNurse,
  open,
} from '../support/world';

test('accessibility: a nurse signs in and enrols MFA using only the keyboard', async ({
  page,
}, info) => {
  const nurse = await newApplicant(info);
  await open(page, '/nurse/sign-in');
  const focusOn = async (id: string) => {
    for (let i = 0; i < 12; i++) {
      if ((await page.evaluate(() => document.activeElement?.id)) === id) return;
      await page.keyboard.press('Tab');
    }
    throw new Error(`could not reach #${id} with Tab`);
  };
  await focusOn('email');
  // Focus is visible on keyboard navigation.
  const outline = await page.evaluate(
    () => getComputedStyle(document.activeElement as Element).outlineStyle,
  );
  expect(outline).not.toBe('none');
  await page.keyboard.type(nurse.email);
  await focusOn('password');
  await page.keyboard.type(E2E_PASSWORD);
  await page.keyboard.press('Enter');
  const secret = (await page.getByTestId('mfa-secret').textContent())?.trim() as string;
  // The code field takes focus automatically.
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('code');
  await page.keyboard.type(totp(secret));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: `Hello, ${nurse.displayName}` })).toBeVisible();
});

test('responsive: nurse screens fit a 380 px phone without sideways scrolling', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  const shift = await assignedShift(info, nurse, { startInMin: 24 * 60 });
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 380, height: 800 });
  for (const path of [
    '/nurse',
    '/nurse/onboarding',
    '/nurse/schedule',
    '/nurse/schedule?view=calendar',
    `/nurse/shifts/${shift.id}`,
    `/nurse/shifts/${shift.id}/clock`,
    `/nurse/channels/${shift.episodeId}`,
    '/nurse/credentials',
    '/nurse/timesheets',
    '/nurse/payments',
    '/nurse/profile',
    '/nurse/status',
  ]) {
    await open(page, path);
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(380);
  }
  await ctx.close();
});

test('themes: dark mode follows the system and the toggle overrides it', async ({
  browser,
}, info) => {
  const ctx = await browser.newContext({ colorScheme: 'dark' });
  const page = await ctx.newPage();
  await open(page, `${info.project.use.baseURL}/nurse/sign-in`);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await page.locator('html').evaluate((html) => getComputedStyle(html).colorScheme)).toBe(
    'dark',
  );
  const darkBackground = await bg();
  await page.getByRole('button', { name: 'Theme: system' }).click(); // -> light
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const lightBackground = await bg();
  expect(lightBackground).not.toBe(darkBackground);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Theme: light' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(bg).toBe(lightBackground);
  await ctx.close();
});

test('PWA: the nurse portal is installable (manifest, icons, service worker)', async ({
  page,
  request,
}) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/nurse', scope: '/nurse' });
  const sizes = (manifest.icons as { sizes: string }[]).map((i) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));
  for (const icon of manifest.icons as { src: string }[]) {
    const r = await request.get(icon.src);
    expect(r.headers()['content-type']).toBe('image/png');
  }
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  // The worker never caches API responses or pages (privacy).
  expect(await sw.text()).toContain('/api) is left to the network');
  await open(page, '/nurse/sign-in');
  const scope = await page.evaluate(async () => {
    for (let i = 0; i < 50; i++) {
      const reg = await navigator.serviceWorker.getRegistration('/nurse/');
      if (reg) return reg.scope;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  });
  expect(scope).toMatch(/\/nurse\/$/);
});
