import { expect, test } from '@playwright/test';
import { completeShift, staffWhen } from '../support/flows';
import { STAFF, apiAs, browserAs, businessDate, newBenchNurse, open } from '../support/world';

/**
 * Acceptance criterion 5 (N-5.1 to N-5.4, BR-9, BR-10, BR-11): a submitted
 * timesheet goes through Clinical Exec or Ops Exec approval, then Care
 * Coordinator sign-off, then waits for the documentation flag, then becomes
 * payable.
 */
test('AC-5 a timesheet goes through Clinical Exec and Ops Exec approval, CC sign-off, the documentation flag, and becomes payable', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const nurse = await newBenchNurse(info, { taxForms: true });
  const shift = await completeShift(info, nurse, { overrunMin: 5 });

  // The nurse starts the timesheet (prefilled), splits the hours and submits.
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse/timesheets');
  await page.getByRole('button', { name: 'Start timesheet' }).click();
  await expect(page.getByRole('heading', { name: 'Timesheet', exact: true })).toBeVisible();
  await expect(page.getByText('Draft')).toBeVisible();
  await page.getByLabel('Clinical minutes', { exact: true }).fill('600');
  await page.getByRole('button', { name: 'Submit timesheet' }).click();
  await expect(page.getByText(/^Submitted for approval/).first()).toBeVisible();
  const timesheetUrl = page.url();

  const label = `Timesheet for ${nurse.displayName}, ${staffWhen(shift.startsAt)}`;
  const approve = async (email: string, path: string, step: string) => {
    const staff = await browserAs(browser, info, 'staff', email);
    const p = await staff.newPage();
    await open(p, path);
    const card = p.getByRole('region', { name: label });
    await card.getByRole('button', { name: `Approve: ${step}` }).click();
    await expect(card.getByRole('button', { name: `Approve: ${step}` })).toHaveCount(0);
    return { staff, p, card };
  };
  // Clinical hours: Clinical Exec. Non-clinical hours: Ops Exec (in either order).
  const ce = await approve(
    STAFF.clinicalExec,
    '/admin/timesheets',
    'Clinical Executive (clinical hours)',
  );
  await ce.staff.close();
  // N-5.4: locked after the first approval.
  await open(page, timesheetUrl);
  await expect(page.getByText('This timesheet is locked')).toBeVisible();
  const oe = await approve(
    STAFF.opsExec,
    '/admin/timesheets',
    'Operations Executive (non-clinical hours)',
  );
  await oe.staff.close();

  // Care Coordinator final sign-off, then the documentation hold (BR-11).
  const cc = await approve(STAFF.coordinator, '/ops/timesheets', 'Care Coordinator final sign-off');
  const status = cc.card.locator('.cb-badge');
  await expect(status).toHaveText('Held for documentation');
  await cc.card.getByRole('button', { name: 'Mark documentation complete' }).click();
  await expect(status).toHaveText('Approved');
  await cc.staff.close();

  await open(page, timesheetUrl);
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();

  // Payable: the payout run for the period makes it Ready (tax forms complete).
  const billing = await apiAs(info, 'staff', STAFF.billing);
  const run = await billing.post('/api/staff/payouts', {
    data: { periodContaining: businessDate(0, new Date(shift.startsAt)) },
  });
  expect(run.status(), await run.text()).toBe(200);
  // The suite shares one server, and a parallel test (AC-6) prepares and
  // releases whole pay periods, so this payout may already be Paid. Either way
  // it became payable: no hold reasons, and Ready or later.
  const { payouts } = (await run.json()) as {
    payouts: { nurse: { id: string }; status: string; holdReasons: string[] }[];
  };
  expect(payouts.find((p) => p.nurse.id === nurse.id)).toMatchObject({
    status: expect.stringMatching(/^(READY|PAID)$/),
    holdReasons: [],
  });
  await open(page, '/nurse/payments');
  await expect(page.getByText(/^(Ready|Paid)$/)).toBeVisible();
  await ctx.close();
});
