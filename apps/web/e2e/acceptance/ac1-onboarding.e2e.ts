import { expect, test } from '@playwright/test';
import { totp } from '../support/totp';
import { PDF, STAFF, browserAs, unique, open } from '../support/world';

/**
 * Acceptance criterion 1 (N-1.1, N-1.5, N-1.6, N-2.1, N-2.2, BR-2):
 * a new applicant signs up, uploads four credentials, signs both agreements,
 * is verified by staff and reaches Bench Approved. All through the screens.
 */
test('AC-1 applicant signs up, uploads four credentials, signs both agreements, is verified and reaches Bench Approved', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(120_000);
  const name = unique('Ac');
  const email = `${name.toLowerCase()}@nurse.test`;
  const password = 'an e2e passphrase for AC-1';

  // Sign up (screen: applicant sign-up).
  await open(page, '/nurse/sign-up');
  await page.getByLabel('Legal name').fill(`${name} Applicant`);
  await page.getByLabel('Name shown to the team').fill(name);
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mobile phone').fill('+1 555 0160');
  await page.getByLabel('Role', { exact: true }).selectOption('RN');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel(/Email me/).check();
  const [signup] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/auth/sign-up' &&
        response.request().method() === 'POST',
    ),
    page.getByRole('button', { name: 'Create account' }).click(),
  ]);
  expect(signup.status(), await signup.text()).toBe(202);
  await expect(page.getByText('Check your email')).toBeVisible();

  // Confirm the email from the link.
  const mail = await (
    await page.request.get(`/api/test/outbox?to=${encodeURIComponent(email)}`)
  ).json();
  const link = /(\/verify-email\?token=[\w-]+)/.exec(mail[0].text)?.[1] as string;
  await open(page, link);
  await page.getByRole('button', { name: 'Confirm my email' }).click();
  await expect(page.getByText('Email confirmed')).toBeVisible();

  // Sign in with password, then enrol an authenticator (N-1.1).
  await open(page, '/nurse/sign-in');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText('Set up two-step sign-in')).toBeVisible();
  const secret = (await page.getByTestId('mfa-secret').textContent())?.trim() as string;
  await page.getByLabel('6-digit code').fill(totp(secret));
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: `Hello, ${name}` })).toBeVisible();

  // Upload the four credentials (N-2.2).
  await open(page, '/nurse/credentials');
  for (const label of ['Nursing licence', 'CPR certification', 'TB test', 'Background check']) {
    const card = page.getByRole('region', { name: label });
    await card.getByText('Upload document').click();
    await card
      .getByLabel('File')
      .setInputFiles({ name: 'doc.pdf', mimeType: 'application/pdf', buffer: PDF });
    await card.getByLabel('Issue date').fill('2026-01-05');
    await card.getByLabel('Expiry date').fill('2029-01-05');
    await card.getByRole('button', { name: `Upload ${label}` }).click();
    await expect(card.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 15_000 });
  }

  // Sign the privacy acknowledgement (N-1.6) on the e-signature page.
  await open(page, '/nurse/onboarding');
  await expect(page.getByText('Stage: Credentialing')).toBeVisible();
  await page.getByRole('button', { name: 'Sign privacy acknowledgement' }).click();
  await page.getByRole('button', { name: 'Sign document' }).click();
  await expect(page).toHaveURL(/\/nurse\/onboarding$/);

  // Staff verify the four credentials in the admin screens.
  const staff = await browserAs(browser, info, 'staff', STAFF.clinicalExec);
  const admin = await staff.newPage();
  await open(admin, '/admin');
  const nurseUrl = (await admin
    .getByRole('link', { name: `Open ${name} Applicant` })
    .getAttribute('href'))!;
  await open(admin, nurseUrl);
  const documentUrl = (await admin
    .getByRole('region', { name: 'Nursing licence' })
    .getByRole('link', { name: 'doc.pdf' })
    .getAttribute('href'))!;
  const download = await staff.request.get(documentUrl);
  expect(download.ok()).toBe(true);
  expect(await download.body()).toEqual(PDF);
  expect(download.headers()['cache-control']).toBe('private, no-store');
  expect((await page.request.get(documentUrl)).status()).toBe(401);

  await admin.getByLabel('Zone', { exact: true }).selectOption({ label: 'North' });
  await admin.getByLabel('Languages', { exact: true }).fill('Urdu, English');
  await admin.getByRole('button', { name: 'Save scheduling tags' }).click();
  await expect(admin.getByText('Scheduling tags saved.')).toBeVisible();
  const profile = await (await page.request.get('/api/nurse/me')).json();
  expect(profile).toMatchObject({ zone: 'North', languages: ['Urdu', 'English'] });
  for (const label of ['Nursing licence', 'CPR certification', 'TB test', 'Background check']) {
    const section = admin.getByRole('region', { name: label });
    await section.getByRole('button', { name: 'Verify', exact: true }).click();
    await expect(section.getByText('Verified', { exact: true }).first()).toBeVisible();
  }
  await staff.close();

  // Contract Sent: sign the contractor agreement (N-1.5), then Bench Approved (BR-2).
  await page.reload();
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1');
  await expect(page.getByText('Stage: Contract sent')).toBeVisible();
  await page.getByRole('button', { name: 'Sign contractor agreement' }).click();
  await page.getByRole('button', { name: 'Sign document' }).click();
  await expect(page.getByText('Stage: Bench approved')).toBeVisible();
  await expect(
    page.getByText('You are on the bench: you can be assigned to shifts.'),
  ).toBeVisible();
});
