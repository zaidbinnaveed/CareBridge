import { expect, test } from '@playwright/test';
import { totp } from '../support/totp';
import { assignedShift, browserAs, enrolMfa, newBenchNurse, open } from '../support/world';

test('N-3.4 N-3.5 the episode channel warns about clinical words and posts only when the nurse confirms', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  const shift = await assignedShift(info, nurse, { startInMin: 24 * 60 });
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, `/nurse/channels/${shift.episodeId}`);
  await expect(page.getByRole('heading', { name: 'Team channel: Margaret' })).toBeVisible();

  const note = `Handover: gave her meds at 9 (${nurse.displayName})`;
  await page.getByLabel('Message or handoff note').fill(note);
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  const warning = page
    .getByRole('status')
    .filter({ hasText: 'This may contain clinical information' });
  await expect(warning).toContainText('meds');
  await expect(page.getByText(note)).toHaveCount(0); // not posted yet, and not silently blocked
  await page.getByRole('button', { name: 'Post anyway' }).click();
  const posted = page.getByRole('listitem').filter({ hasText: note });
  await expect(posted).toBeVisible();
  await expect(posted.getByText('Posted despite the clinical-content warning')).toBeVisible();
  await ctx.close();
});

test('N-1.2 N-1.3 N-1.4 profile: contact details and availability; a new email waits for verification', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  const secret = await enrolMfa(info, nurse.email);
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse/profile');
  await expect(page.getByText('Zone (set by staff)')).toBeVisible();
  await page.getByLabel('Mobile phone').fill('+1 555 0177');
  await page.getByRole('button', { name: 'Add a time window' }).click();
  await page.getByLabel('Day', { exact: true }).last().selectOption('6');
  await page.getByLabel('From', { exact: true }).last().fill('09:00');
  await page.getByLabel('To', { exact: true }).last().fill('17:00');
  const newEmail = `new.${nurse.email}`;
  await page.getByLabel('Email', { exact: true }).fill(newEmail);
  // Owner decision 2026-11-28: an email change always needs a fresh code.
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/enter a code from your authenticator app/i)).toBeVisible();
  await page
    .getByRole('region', { name: 'Contact details' })
    .getByLabel('6-digit code from your authenticator app')
    .fill(totp(secret));
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText(/We sent a link to your new email address/)).toBeVisible();
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1');
  await expect(page.getByText(`Waiting for you to confirm ${newEmail}.`)).toBeVisible();
  await expect(page.getByLabel('Mobile phone')).toHaveValue('+1 555 0177');
  await expect(page.getByLabel('Day', { exact: true }).last()).toHaveValue('6');

  const mail = await (
    await page.request.get(`/api/test/outbox?to=${encodeURIComponent(newEmail)}`)
  ).json();
  const link = /(\/verify-email\?token=[\w-]+)/.exec(mail[0].text)?.[1] as string;
  await open(page, link);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByText('Email confirmed')).toBeVisible();
  await ctx.close();
});

test('N-3.1 schedule: the shift appears in the list and the month calendar', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  await assignedShift(info, nurse, { startInMin: 2 * 24 * 60 });
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse/schedule');
  await expect(page.getByRole('region', { name: 'Upcoming' }).getByRole('link')).toHaveCount(1);
  await page.getByRole('link', { name: 'Calendar' }).click();
  // Wait for the calendar before counting, or the count can see the list view.
  await expect(page.getByRole('link', { name: 'Next ›' })).toBeVisible();
  // The shift may fall in next month at month end.
  const shiftLinks = page.getByRole('link', { name: /^Shift \d{4}-\d{2}-\d{2} at/ });
  if ((await shiftLinks.count()) === 0) await page.getByRole('link', { name: 'Next ›' }).click();
  await expect(shiftLinks).toHaveCount(1);
  await shiftLinks.click();
  await expect(page.getByText('100 Example Street')).toBeVisible();
  await ctx.close();
});
