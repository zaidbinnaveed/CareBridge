import { expect, test } from '@playwright/test';
import { STAFF, browserAs, newBenchNurse, open, unique } from '../support/world';

test('Phase 2 Lead to Active, integrated staffing and Phase 1 nurse schedule', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  const assistant = await browserAs(browser, info, 'staff', 'med.assistant@carebridge.test');
  const staff = await browserAs(browser, info, 'staff', STAFF.coordinator);
  const office = await assistant.newPage();
  const name = unique('Intake');
  await open(office, '/ops/leads');
  await office.getByLabel('Contact name').fill(name);
  await office.getByLabel('Postal code').fill('10001');
  await office.getByLabel('Email', { exact: true }).fill('payer@example.test');
  await office.getByLabel('Source').selectOption('PARTNER');
  await office.getByRole('button', { name: 'Create lead' }).click();

  const lead = office
    .locator('li')
    .filter({ has: office.getByRole('heading', { name, exact: true }) });
  await expect(lead.getByText(/REF-\d{4}-\d{4}/)).toBeVisible();
  await expect(lead.getByText(/Callback due/)).toBeVisible();
  await lead.getByRole('button', { name: 'Record callback' }).click();
  await lead.getByText('Screen and complete intake').click();
  for (const [label, value] of Object.entries({
    'Member first name': name,
    'Member last name': 'Example',
    'Payer first name': 'Test',
    'Payer last name': 'Payer',
    'Service address': '27 Example Avenue',
    City: 'Sampletown',
    Region: 'NY',
    'Service latitude': '40.7506',
    'Service longitude': '-73.9972',
  })) {
    await lead.getByLabel(label, { exact: true }).fill(value);
  }
  await lead.getByLabel('Care Coordinator').selectOption({ index: 1 });
  await lead.getByRole('button', { name: 'Complete intake' }).click();
  await expect(lead).toHaveCount(0);

  const ops = await staff.newPage();
  await open(ops, '/ops/episodes');
  await ops.getByRole('link', { name, exact: true }).click();
  await expect(ops.getByText('RN assessment pending')).toBeVisible();
  const episodePath = new URL(ops.url()).pathname;
  const episodeId = episodePath.split('/').at(-1)!;
  expect(
    (await assistant.request.get('/api/staff/operations/episodes/' + episodeId)).status(),
  ).toBe(403);
  await ops.getByRole('link', { name: 'Open vendor simulator' }).click();
  await ops.getByRole('button', { name: 'Simulate external assessment' }).click();
  await expect(ops.getByRole('status')).toHaveText('Synthetic assessment flag received');
  await ops.getByRole('link', { name: 'Back to episode' }).click();
  await ops.getByLabel('Complexity band').selectOption('GREEN');
  await ops.getByRole('button', { name: 'Record assessment and band' }).click();
  await ops.getByLabel('Weekly NTE cap (PKR)').fill('80000');
  await ops.getByRole('button', { name: 'Save quote version' }).click();
  await expect(ops.getByText('Version 1', { exact: true })).toBeVisible();
  await ops.getByRole('button', { name: 'Send agreement' }).click();
  await expect(ops.getByText(/Agreement EOC-.*sent/)).toBeVisible();

  await ops.getByRole('link', { name: 'Open vendor simulator' }).click();
  await ops.getByRole('link', { name: 'Open simulated family agreement' }).click();
  await expect(ops.getByRole('heading', { name: 'Family agreement' })).toBeVisible();
  await ops.getByRole('button', { name: 'Sign document' }).click();
  await expect(ops.getByText('Agreement signed', { exact: true })).toBeVisible();
  await ops.getByRole('button', { name: 'Activate episode' }).click();
  await expect(ops.getByRole('alert').filter({ hasText: 'retainer not funded' })).toBeVisible();

  await ops.getByRole('link', { name: 'Open vendor simulator' }).click();
  await ops.getByLabel('Synthetic deposit amount').fill('72000');
  await ops.getByRole('button', { name: 'Simulate verified payment and deposit' }).click();
  await expect(ops.getByRole('status')).toHaveText('Synthetic deposit confirmed');
  await ops.getByRole('link', { name: 'Back to episode' }).click();
  await ops.getByRole('button', { name: 'Activate episode' }).click();
  await ops.getByRole('link', { name: 'Staff this episode' }).click();
  await expect(ops.getByLabel('Episode', { exact: true })).toHaveValue(episodeId);
  await ops.getByRole('button', { name: 'Create shift' }).click();
  const shift = ops.getByRole('region', { name: /^Shift EOC/ }).filter({ hasText: name });
  await shift.getByLabel('Nurse').selectOption({ label: nurse.displayName + ' (RN)' });
  await shift.getByRole('button', { name: 'Assign' }).click();
  await expect(shift.getByText(nurse.displayName, { exact: true })).toBeVisible();

  const nurseBrowser = await browserAs(browser, info, 'nurse', nurse.email);
  const nursePage = await nurseBrowser.newPage();
  await open(nursePage, '/nurse/schedule');
  await nursePage.getByRole('link', { name: new RegExp(name + ' .* Sampletown') }).click();
  await expect(nursePage.getByText('27 Example Avenue')).toBeVisible();
  await nurseBrowser.close();
  await staff.close();
  await assistant.close();
});
