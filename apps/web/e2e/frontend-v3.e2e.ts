import { expect, test } from '@playwright/test';

test('V3 homepage preserves content and navigation at supported viewport sizes', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'chromium', 'This test sets all viewport sizes explicitly.');
  await page.goto('/');
  for (const [width, height] of [
    [360, 800],
    [390, 844],
    [768, 1024],
    [1024, 768],
    [1440, 900],
    [1920, 1080],
  ]) {
    if (width === undefined || height === undefined) throw new Error('Incomplete viewport');
    await page.setViewportSize({ width, height });
    await expect(
      page.getByRole('heading', { level: 1, name: 'The infrastructure behind better home care.' }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
      String(width),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole('button', { name: 'Open navigation' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(menu).toBeFocused();
});

test('V3 product selector synchronizes content and gradient, and motion preference persists', async ({
  page,
}) => {
  await page.goto('/');
  const controls = page.getByRole('group', { name: 'Choose a preview' });
  const timesheets = controls.getByRole('button', { name: 'Timesheets' });
  await timesheets.click();
  await expect(timesheets).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Your timesheets', exact: true })).toBeVisible();
  await expect(page.locator('.v3-frame-color-2')).toHaveAttribute('data-active', 'true');
  const preference = page.getByRole('switch', { name: 'Reduce motion' });
  await preference.check();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'paused');
  await page.reload();
  await expect(preference).toBeChecked();
  await expect(page.locator('.v3-path-signal').first()).toHaveCSS('animation-iteration-count', '1');
  await preference.uncheck();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('.v3-path-signal').first()).toHaveCSS('animation-iteration-count', '1');
});
