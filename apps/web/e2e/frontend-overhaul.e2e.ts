import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { STAFF, assignedShift, browserAs, newBenchNurse, open } from './support/world';

test('workspace navigation and representative screens fit desktop, tablet and phone', async ({
  browser,
  page: publicPage,
}, info) => {
  test.skip(info.project.name !== 'chromium', 'This test sets all viewport sizes explicitly.');
  test.setTimeout(240_000);
  const nurse = await newBenchNurse(info);
  const shift = await assignedShift(info, nurse, { startInMin: 5 });
  const nurseContext = await browserAs(browser, info, 'nurse', nurse.email, {
    colorScheme: 'light',
  });
  const staffContext = await browserAs(browser, info, 'staff', STAFF.opsExec, {
    colorScheme: 'light',
  });
  const nursePage = await nurseContext.newPage();
  const adminPage = await staffContext.newPage();
  const operationsPage = await staffContext.newPage();
  const capture = process.env.CAREBRIDGE_CAPTURE_DIR;
  const screens = [
    [publicPage, 'landing', '/'],
    [publicPage, 'login', '/nurse/sign-in'],
    [nursePage, 'nurse-dashboard', '/nurse'],
    [nursePage, 'schedule', '/nurse/schedule?view=calendar'],
    [nursePage, 'shift-detail', '/nurse/shifts/' + shift.id],
    [nursePage, 'clock', '/nurse/shifts/' + shift.id + '/clock'],
    [nursePage, 'credentials', '/nurse/credentials'],
    [nursePage, 'timesheets', '/nurse/timesheets'],
    [adminPage, 'admin-dashboard', '/admin/dashboard'],
    [operationsPage, 'operations-tasks', '/ops'],
  ] as const;
  const sizes = [
    [1440, 900],
    [1024, 768],
    [390, 844],
  ] as const;
  if (capture) await mkdir(capture, { recursive: true });
  try {
    for (const [page, name, route] of screens) {
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        await open(page, route);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
          name + ' at ' + width,
        ).toBeLessThanOrEqual(width);
        if (capture) {
          await page.screenshot({
            path: join(capture, name + '-' + width + '.jpg'),
            type: 'jpeg',
            quality: 82,
            animations: 'disabled',
          });
        }
      }
    }

    for (const width of [360, 768, 1680]) {
      await nursePage.setViewportSize({ width, height: 844 });
      await open(nursePage, '/nurse');
      expect(
        await nursePage.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
    }
    await nursePage.getByRole('button', { name: 'Collapse sidebar' }).click();
    await expect(nursePage.getByRole('button', { name: 'Expand sidebar' })).toBeVisible();
    await nursePage.getByRole('button', { name: 'Expand sidebar' }).click();
    for (const [width, height] of sizes) {
      await nursePage.setViewportSize({ width, height });
      await open(nursePage, '/nurse');
      await expect(nursePage.getByRole('heading', { level: 1 })).toBeVisible();
      if (width < 840) {
        await nursePage.getByRole('button', { name: 'Open workspace navigation' }).click();
        await expect(nursePage.getByRole('dialog')).toBeVisible();
      }
      if (capture)
        await nursePage.screenshot({
          path: join(capture, 'navigation-' + width + '.jpg'),
          type: 'jpeg',
          quality: 82,
          animations: 'disabled',
        });
      if (width < 840) {
        await nursePage.keyboard.press('Escape');
        await expect(nursePage.getByRole('dialog')).toHaveCount(0);
        await expect(
          nursePage.getByRole('button', { name: 'Open workspace navigation' }),
        ).toBeFocused();
      }
    }
  } finally {
    await Promise.all([nurseContext.close(), staffContext.close(), nurse.api.dispose()]);
  }
});
