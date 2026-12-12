import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { approveAll, markDocumentationComplete, submittedTimesheet } from './support/flows';
import {
  apiAs,
  assignedShift,
  browserAs,
  businessDate,
  newBenchNurse,
  open,
  STAFF,
} from './support/world';

test('capture V3 workflows with synthetic fixtures', async ({ browser }, info) => {
  const path = process.env.CAREBRIDGE_CAPTURE_DIR;
  test.skip(
    !path || info.project.name !== 'chromium',
    'Run with CAREBRIDGE_CAPTURE_DIR and Chromium.',
  );
  if (!path) return;
  test.setTimeout(180_000);
  await mkdir(path, { recursive: true });
  const nurse = await newBenchNurse(info, { taxForms: true });
  const { shift: completed, timesheet } = await submittedTimesheet(info, nurse);
  const { cc } = await approveAll(info, timesheet.id, ['CLINICAL_EXEC']);
  await markDocumentationComplete(cc, completed.id);
  const billing = await apiAs(info, 'staff', STAFF.billing);
  expect(
    (
      await billing.post('/api/staff/payouts', {
        data: { periodContaining: businessDate(0, new Date(completed.startsAt)) },
      })
    ).ok(),
  ).toBe(true);
  const shift = await assignedShift(info, nurse, { startInMin: 24 * 60, episode: 1 });
  const nurseContext = await browserAs(browser, info, 'nurse', nurse.email, {
    colorScheme: 'light',
  });
  const clinicalContext = await browserAs(browser, info, 'staff', STAFF.clinicalExec, {
    colorScheme: 'light',
  });
  const coordinatorContext = await browserAs(browser, info, 'staff', STAFF.coordinator, {
    colorScheme: 'light',
  });
  const managementContext = await browserAs(browser, info, 'staff', STAFF.opsExec, {
    colorScheme: 'light',
  });
  const auditorContext = await browserAs(browser, info, 'staff', STAFF.auditor, {
    colorScheme: 'light',
  });
  const nursePage = await nurseContext.newPage();
  const adminPage = await clinicalContext.newPage();
  const opsPage = await coordinatorContext.newPage();
  const capture = async (page: Page, route: string, name: string) => {
    await open(page, route);
    await expect(page.getByRole('heading', { level: 1 }), route).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
      path: join(path, name + '.jpg'),
      fullPage: true,
      animations: 'disabled',
      type: 'jpeg',
      quality: 82,
    });
  };
  try {
    await capture(nursePage, '/nurse/onboarding', 'nurse-onboarding');
    await capture(nursePage, '/nurse/credentials', 'nurse-credentials');
    await nursePage.getByText('Upload a new document', { exact: true }).first().click();
    await expect(nursePage.locator('[data-component="CB-U07"]').first()).toBeVisible();
    await nursePage.screenshot({
      path: join(path, 'nurse-credential-upload.jpg'),
      fullPage: true,
      animations: 'disabled',
      type: 'jpeg',
      quality: 82,
    });
    for (const [route, name] of [
      ['/nurse/schedule', 'nurse-schedule-list'],
      ['/nurse/channels', 'nurse-channels'],
      ['/nurse/channels/' + shift.episodeId, 'nurse-episode-communication'],
      ['/nurse/more', 'nurse-more'],
      ['/nurse/timesheets', 'nurse-timesheets-history'],
      ['/nurse/timesheets/' + timesheet.id, 'nurse-timesheet-detail'],
      ['/nurse/payments', 'nurse-payments'],
      ['/nurse/profile', 'nurse-profile'],
    ] as const)
      await capture(nursePage, route, name);

    await capture(adminPage, '/admin', 'admin-nurse-roster');
    await adminPage.getByRole('searchbox', { name: 'Search nurses' }).fill(nurse.displayName);
    await adminPage.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(adminPage.getByRole('row').filter({ hasText: nurse.displayName })).toHaveCount(1);
    await capture(adminPage, '/admin/nurses/' + nurse.id, 'admin-credential-review');
    await capture(adminPage, '/admin/timesheets', 'admin-timesheet-approvals');
    for (const route of [
      'dashboard',
      'reconciliation',
      'configuration',
      'reports',
      'staff',
      'payouts',
      'jobs',
    ]) {
      await capture(adminPage, '/admin/' + route, 'admin-' + route);
    }
    await capture(await managementContext.newPage(), '/admin/partners', 'admin-partners');
    await capture(await auditorContext.newPage(), '/admin/audit', 'admin-audit');
    await capture(opsPage, '/ops/shifts', 'ops-shift-management');
    for (const [route, name] of [
      ['/ops/leads', 'ops-leads'],
      ['/ops/episodes', 'ops-episodes'],
      ['/ops/episodes/' + shift.episodeId, 'ops-episode-detail'],
      ['/ops/episodes/' + shift.episodeId + '/simulation', 'ops-simulation'],
      ['/ops/geo-exceptions', 'ops-geolocation-exceptions'],
      ['/ops/timesheets', 'ops-approval-queue'],
    ] as const)
      await capture(opsPage, route, name);

    const executive = await apiAs(info, 'staff', STAFF.clinicalExec);
    try {
      const response = await executive.post('/api/staff/nurses/' + nurse.id + '/stage', {
        data: { action: 'EXEC_HOLD', reason: 'Illustrative credential review' },
      });
      expect(response.ok(), await response.text()).toBe(true);
    } finally {
      await executive.dispose();
    }
    await capture(nursePage, '/nurse/status', 'nurse-bench-hold');
    const executiveAfterHold = await apiAs(info, 'staff', STAFF.clinicalExec);
    try {
      const inactive = await executiveAfterHold.post('/api/staff/nurses/' + nurse.id + '/stage', {
        data: { action: 'EXEC_INACTIVATE', reason: 'Illustrative account closure' },
      });
      expect(inactive.ok(), await inactive.text()).toBe(true);
    } finally {
      await executiveAfterHold.dispose();
    }
    await capture(nursePage, '/nurse/status', 'nurse-inactive');
  } finally {
    await Promise.all([
      managementContext.close(),
      auditorContext.close(),
      nurseContext.close(),
      clinicalContext.close(),
      coordinatorContext.close(),
      nurse.api.dispose(),
      billing.dispose(),
      cc.dispose(),
    ]);
  }
});
