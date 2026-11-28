import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { approveAll, markDocumentationComplete, submittedTimesheet } from '../support/flows';
import { PDF, STAFF, browserAs, businessDate, newBenchNurse, open } from '../support/world';

/**
 * Acceptance criterion 6 (N-2.5, N-6.1 to N-6.3, BR-12): a payout is held with
 * a visible reason when tax forms are missing, and released once they are
 * submitted. Then it is paid and the remittance PDF downloads.
 */
test('AC-6 a payout is held with a visible reason without tax forms and released once they are submitted', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const nurse = await newBenchNurse(info, { taxForms: false });
  const { shift, timesheet } = await submittedTimesheet(info, nurse);
  const { cc } = await approveAll(info, timesheet.id, ['CLINICAL_EXEC']);
  await markDocumentationComplete(cc, shift.id);
  const period = businessDate(0, new Date(shift.startsAt));

  // Billing prepares the run in the Admin screens: the payout is Held for tax forms.
  const billing = await browserAs(browser, info, 'staff', STAFF.billing);
  const admin = await billing.newPage();
  await open(admin, '/admin/payouts');
  await admin.getByLabel('Any date in the pay period').fill(period);
  await admin.getByRole('button', { name: 'Prepare payout run' }).click();
  const card = admin.getByRole('region', { name: new RegExp(`^Payout for ${nurse.displayName},`) });
  await expect(card.getByText('Held', { exact: true })).toBeVisible();
  await expect(card.getByText(/tax forms are not complete/)).toBeVisible();
  await billing.close();

  // The nurse sees the reason in plain language, and submits the tax forms.
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse/payments');
  await expect(page.getByText('Payment on hold')).toBeVisible();
  await expect(
    page.getByText(
      'Your tax forms are not complete. Please submit them so we can release your payment.',
    ),
  ).toBeVisible();
  await open(page, '/nurse/credentials');
  await page
    .getByLabel('Tax form file')
    .setInputFiles({ name: 'tax.pdf', mimeType: 'application/pdf', buffer: PDF });
  await page.getByRole('button', { name: 'Submit tax form' }).click();
  await expect(page.getByText('Tax form submitted. Staff will check it.')).toBeVisible();

  // Staff check them (master plan assumption 8): the payout is released (Ready).
  const exec = await browserAs(browser, info, 'staff', STAFF.opsExec);
  const ep = await exec.newPage();
  await open(ep, '/admin');
  await ep.getByRole('link', { name: `Open ${nurse.displayName} Tester` }).click();
  await ep.getByRole('button', { name: 'Verify tax forms' }).click();
  await expect(ep.getByText('Verify tax forms')).toHaveCount(0);
  await open(page, '/nurse/payments');
  await expect(page.getByText('Ready', { exact: true })).toBeVisible();
  await expect(page.getByText('Payment on hold')).toHaveCount(0);

  // An executive releases it to the (fake) payout rail; it is paid; the remittance downloads.
  await open(ep, '/admin/payouts');
  await ep.getByLabel('Any date in the pay period').fill(period);
  for (const [button, path] of [
    ['Release ready payouts', '/api/staff/payouts/release'],
    ['Simulate rail settlement', '/api/staff/payouts/fake-settle'],
  ] as const) {
    const [response] = await Promise.all([
      ep.waitForResponse((r) => r.url().endsWith(path)),
      ep.getByRole('button', { name: button }).click(),
    ]);
    expect(response.status(), button).toBe(200);
  }
  await open(page, '/nurse/payments');
  await expect(page.getByText('Paid', { exact: true })).toBeVisible();
  // Owner decision 2026-11-28: amounts in PKR, e.g. "Rs 12,500".
  await expect(page.getByText(/^Rs \d{1,3}(,\d{3})*(\.\d{2})?$/).first()).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download remittance (PDF)' }).click();
  const file = await (await download).path();
  expect(readFileSync(file).subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
  await exec.close();
  await ctx.close();
});
