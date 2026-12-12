import { addDays, localDateInZone, payPeriodContaining } from '@carebridge/domain';
import {
  expect,
  test,
  type APIRequestContext,
  type BrowserContextOptions,
  type Page,
} from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { approveAll, markDocumentationComplete } from '../support/flows';
import { totp } from '../support/totp';
import {
  BUSINESS_TZ,
  E2E_PASSWORD,
  STAFF,
  apiAs,
  at,
  browserAs,
  newBenchNurse,
  open,
  unique,
} from '../support/world';

async function accept(
  api: APIRequestContext,
  url: string,
  data: object,
  headers?: Record<string, string>,
  status = 200,
) {
  const response = await api.post(url, { data, ...(headers ? { headers } : {}) });
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}

const ops = '/api/staff/operations';

async function createQuotedEpisode(
  cc: APIRequestContext,
  coordinatorId: string,
  name: string,
  existingLeadId?: string,
) {
  const email = name.toLowerCase() + '@household.test';
  const lead = existingLeadId
    ? { id: existingLeadId }
    : await accept(cc, ops, {
        action: 'createLead',
        source: 'PHONE',
        contactName: name,
        contactEmail: email,
        postalCode: '10001',
      });
  await accept(cc, ops, { action: 'contact', id: lead.id });
  const { id } = (await accept(cc, ops, {
    action: 'intake',
    id: lead.id,
    coordinatorId,
    firstName: name,
    lastName: 'Example',
    payerFirstName: 'Test',
    payerLastName: 'Payer',
    payerEmail: email,
    addressLine1: '54 Example Avenue',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    smsConsent: false,
    emailConsent: false,
  })) as { id: string };
  await accept(cc, '/api/dev/operations', { action: 'assessment', id });
  await accept(cc, ops, { action: 'assessment', id, complexity: 'GREEN' });
  await accept(cc, ops, { action: 'quote', id, tier: 'RN', weeklyHours: 8, capCents: 1_440_000 });
  await accept(cc, ops, { action: 'send', id });
  return { id, email, name };
}

const partnerEndpoint = '/api/partner/referrals';

async function submitPartnerReferral(page: Page, email: string, callbackName: string) {
  await open(page, '/partner');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  const secret = (await page.getByTestId('mfa-secret').textContent())!;
  expect((await page.request.get(partnerEndpoint)).status()).toBe(401);
  await page.getByLabel('6-digit code').fill(totp(secret, new Date(Date.now() - 30_000)));
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Referrals', exact: true })).toBeVisible();
  await page.getByLabel('First initial').fill('R');
  await page.getByLabel('Last initial').fill('E');
  await page.getByLabel('Service postal code').fill('10001');
  await page.getByLabel('Callback contact name').fill(callbackName);
  await page.getByLabel('Callback email').fill(callbackName.toLowerCase() + '@household.test');
  await page.getByRole('button', { name: 'Submit referral' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'submitted' })).toBeVisible();
  const link = page.getByRole('link', { name: /^REF-/ });
  const code = (await link.textContent())!;
  await link.click();
  await expect(page.getByText('R. E.', { exact: true })).toBeVisible();
  return code;
}

test('Phases 1–5 follow a referral through family signing, nursing and reconciliation', async ({
  browser,
  page: familyPage,
}, info) => {
  test.setTimeout(180_000);
  const capture = info.project.name === 'chromium' ? process.env.CAREBRIDGE_CAPTURE_DIR : undefined;
  if (capture) await mkdir(capture, { recursive: true });
  async function evidence(page: Page, name: string) {
    if (capture)
      await page.screenshot({
        path: join(capture, name + '.jpg'),
        fullPage: true,
        animations: 'disabled',
        quality: 82,
        type: 'jpeg',
      });
  }
  const nurse = await newBenchNurse(info);
  const cc = await apiAs(info, 'staff', STAFF.coordinator);
  const seeded = (await (await cc.get('/api/staff/episodes')).json()) as {
    coordinatorId: string;
  }[];
  const name = unique('Review');
  const partnerName = unique('Clinic');
  const partnerEmail = partnerName.toLowerCase() + '@partner.test';
  const partnerAdmin = await browserAs(browser, info, 'staff', STAFF.opsExec);
  const adminPage = await partnerAdmin.newPage();
  await open(adminPage, '/admin/partners');
  await adminPage.getByLabel('Organization name').fill(partnerName);
  await adminPage.getByRole('button', { name: 'Add organization' }).click();
  const organization = adminPage.getByRole('listitem').filter({
    has: adminPage.getByRole('heading', { name: partnerName, exact: true }),
  });
  await organization.getByText('Provision partner contact').click();
  await organization.getByLabel('First name').fill('Fictional');
  await organization.getByLabel('Last name').fill('Referrer');
  await organization.getByLabel('Email').fill(partnerEmail);
  await organization.getByLabel('Initial password').fill(E2E_PASSWORD);
  await organization.getByRole('button', { name: 'Create partner account' }).click();
  await expect(organization.getByText(partnerEmail, { exact: false })).toBeVisible();
  const partner = await browser.newContext(info.project.use as BrowserContextOptions);
  const partnerPage = await partner.newPage();
  const code = await submitPartnerReferral(partnerPage, partnerEmail, name);
  await evidence(partnerPage, 'partner-referral-detail');
  const partnerDetail = partnerEndpoint + '/' + code;
  const submittedReferral = await (await partner.request.get(partnerDetail)).json();
  expect(submittedReferral).toEqual({
    code,
    initials: 'R. E.',
    milestone: 'SUBMITTED',
    outcome: 'PENDING',
    submittedAt: expect.any(String),
  });
  const queue = (await (await cc.get('/api/staff/operations/leads')).json()) as {
    id: string;
    contactName: string;
    referralCode: string;
  }[];
  const lead = queue.find((item) => item.referralCode === code);
  expect(lead?.contactName).toBe(name);
  const { id, email } = await createQuotedEpisode(cc, seeded[0]!.coordinatorId, name, lead!.id);
  expect(await (await partner.request.get(partnerDetail)).json()).toEqual({
    ...submittedReferral,
    milestone: 'QUOTED',
  });
  const other = await createQuotedEpisode(cc, seeded[0]!.coordinatorId, unique('Other'));
  const details = '/api/staff/operations/episodes/' + id;
  const sent = await (await cc.get(details)).json();
  const foreign = await (await cc.get('/api/staff/operations/episodes/' + other.id)).json();
  const staffFamily = '/api/staff/operations/family/' + id;
  const familyEndpoint = '/api/family/episodes/' + id;
  await accept(cc, staffFamily, { action: 'provision', password: E2E_PASSWORD });

  await open(familyPage, '/family');
  await expect(familyPage).toHaveURL(/family\/sign-in$/);
  await familyPage.getByLabel('Email').fill(email);
  await familyPage.getByLabel('Password', { exact: true }).fill(E2E_PASSWORD);
  await familyPage.getByRole('button', { name: 'Continue' }).click();
  const secret = (await familyPage.getByTestId('mfa-secret').textContent())!;
  expect((await familyPage.request.get(familyEndpoint)).status()).toBe(401);
  await familyPage.getByLabel('6-digit code').fill(totp(secret, new Date(Date.now() - 30_000)));
  await familyPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(familyPage.getByRole('heading', { name: 'Your care' })).toBeVisible();
  const engagement = familyPage.getByRole('link', { name, exact: true });
  await expect(engagement).toBeVisible();
  await evidence(familyPage, 'family-portal');
  await expect(familyPage.getByRole('link', { name: other.name, exact: true })).toHaveCount(0);

  const outside = '/api/family/episodes/' + other.id;
  const outsideSignature = '/dev/fake-esign/' + foreign.agreements[0].envelopeId;
  expect((await familyPage.request.get(outside)).status()).toBe(404);
  expect((await familyPage.request.get(outside + '/messages')).status()).toBe(404);
  expect(
    (await familyPage.request.post(outside + '/messages', { data: { body: 'Hidden' } })).status(),
  ).toBe(404);
  expect(
    (
      await familyPage.request.post(outside, {
        data: { action: 'deposit', amountCents: 1_440_000, reference: randomUUID() },
      })
    ).status(),
  ).toBe(404);
  expect((await familyPage.request.get(outsideSignature)).status()).toBe(404);
  expect(
    (
      await familyPage.request.post('/api' + outsideSignature, {
        form: { decision: 'sign' },
        maxRedirects: 0,
      })
    ).status(),
  ).toBe(404);
  expect((await familyPage.request.get('/api/nurse/me')).status()).toBe(401);
  expect((await familyPage.request.get('/api/staff/episodes')).status()).toBe(401);

  await engagement.click();
  await familyPage.getByRole('link', { name: 'Review and sign family agreement' }).click();
  await expect(familyPage.getByRole('heading', { name: 'Family agreement' })).toBeVisible();
  await evidence(familyPage, 'dev-fake-esign');
  await familyPage.getByRole('button', { name: 'Sign document' }).click();
  await expect(familyPage).toHaveURL('/family/episodes/' + id);
  expect(await (await partner.request.get(partnerDetail)).json()).toEqual({
    ...submittedReferral,
    milestone: 'CONTRACTED',
  });
  expect((await partner.request.get(familyEndpoint)).status()).toBe(401);
  expect((await familyPage.request.get(partnerDetail)).status()).toBe(401);
  expect((await partner.request.get(details)).status()).toBe(401);
  expect((await partner.request.get('/api/nurse/me')).status()).toBe(401);
  await familyPage.getByLabel('Deposit amount (PKR)').fill('14400');
  await familyPage.getByRole('button', { name: 'Simulate deposit' }).click();
  await expect(familyPage.getByText('Rs 14,400 available')).toBeVisible();
  await accept(cc, ops, { action: 'activate', id });
  await partnerPage.reload();
  await expect(partnerPage.getByText('Care started', { exact: true })).toBeVisible();
  await expect(partnerPage.getByText('Admitted', { exact: true })).toBeVisible();
  await partnerPage.getByRole('link', { name: 'All referrals' }).click();
  await expect(partnerPage.getByText('50 points', { exact: true }).first()).toBeVisible();
  await expect(partnerPage.getByText('Preferred', { exact: true }).first()).toBeVisible();
  await evidence(partnerPage, 'partner-portal');
  await evidence(familyPage, 'family-episode');

  // The desktop and mobile projects reconcile different weeks on their shared server.
  const thisWeek = payPeriodContaining(localDateInZone(new Date(), BUSINESS_TZ)).start;
  const careWeek = addDays(thisWeek, info.project.name === 'mobile' ? 28 : 21);
  const startsAt = new Date(careWeek + 'T03:00:00Z');
  const endsAt = new Date(+startsAt + 8 * 3_600_000);
  const shift = await accept(
    cc,
    '/api/staff/shifts',
    {
      episodeId: id,
      roleTier: 'RN',
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      replacementRequired: false,
    },
    undefined,
    201,
  );
  await accept(cc, '/api/staff/shifts/' + shift.id + '/assign', {
    nurseId: nurse.id,
    acknowledgeFatigueWarning: true,
  });
  await familyPage.reload();
  await expect(familyPage.getByText(nurse.displayName.split(' ')[0] + ' · RN')).toBeVisible();
  const assignment = (await (await familyPage.request.get(familyEndpoint)).json()).schedule[0];
  expect(Object.keys(assignment).sort()).toEqual(['endsAt', 'firstName', 'id', 'role', 'startsAt']);

  await accept(
    cc,
    '/api/staff/channels/' + id + '/messages',
    { body: 'Internal handoff' },
    undefined,
    201,
  );
  await accept(cc, staffFamily + '/messages', { body: 'Your visit is scheduled.' });
  await familyPage.reload();
  await expect(familyPage.getByText('Your visit is scheduled.')).toBeVisible();
  await expect(familyPage.getByText('Internal handoff')).toHaveCount(0);
  await familyPage
    .getByLabel('Message or handoff note')
    .fill('Thank you for scheduling the visit.');
  await familyPage.getByRole('button', { name: 'Post', exact: true }).click();
  await expect(familyPage.getByText('Thank you for scheduling the visit.')).toBeVisible();
  const handoff = await (await cc.get('/api/staff/channels/' + id + '/messages')).json();
  expect(handoff.messages.map((row: { body: string }) => row.body)).toEqual(['Internal handoff']);

  await familyPage.setExtraHTTPHeaders(at(startsAt));
  await accept(
    cc,
    staffFamily,
    { action: 'requestIncrease', amountCents: 1_500_000 },
    at(startsAt),
  );
  await familyPage.reload();
  await familyPage.getByRole('button', { name: 'Decline increase' }).click();
  await expect(familyPage.getByText('declined', { exact: true })).toBeVisible();
  const increase = await accept(
    cc,
    staffFamily,
    { action: 'requestIncrease', amountCents: 1_600_000 },
    at(startsAt),
  );
  const deniedResponse = await familyPage.request.post(outside, {
    data: { action: 'respond', requestId: increase.id, accept: true },
  });
  expect(deniedResponse.status()).toBe(404);
  await familyPage.reload();
  await familyPage.getByRole('button', { name: 'Accept increase' }).click();
  await expect(familyPage.getByText('accepted', { exact: true })).toBeVisible();
  await expect(familyPage.getByText(/billed of Rs 16,000/)).toBeVisible();

  const position = { lat: 40.7506, lng: -73.9972, accuracyM: 5 };
  const nurseShift = '/api/nurse/shifts/' + shift.id;
  await accept(nurse.api, nurseShift + '/clock-in', { position }, at(startsAt));
  for (const item of ['arrival-check', 'home-safety']) {
    const tick = await nurse.api.post(nurseShift + '/checklist/' + item, { headers: at(startsAt) });
    expect(tick.status(), await tick.text()).toBe(200);
  }
  await accept(nurse.api, nurseShift + '/clock-out', { position }, at(endsAt));
  const timesheet = await accept(
    nurse.api,
    '/api/nurse/timesheets',
    { shiftId: shift.id },
    at(endsAt),
    201,
  );
  const submitted = await nurse.api.post('/api/nurse/timesheets/' + timesheet.id + '/submit', {
    headers: at(endsAt),
  });
  expect(submitted.status(), await submitted.text()).toBe(200);
  const approved = await approveAll(info, timesheet.id, ['CLINICAL_EXEC']);
  await markDocumentationComplete(approved.cc, shift.id);
  await approved.cc.dispose();

  const reviewAt = addDays(careWeek, 7) + 'T03:00:00Z';
  const bill = await apiAs(info, 'staff', STAFF.billing);
  const draft = await accept(
    bill,
    '/api/staff/management',
    { action: 'prepare', date: careWeek },
    at(reviewAt),
  );
  expect(draft.summary.episodes).toContainEqual(
    expect.objectContaining({ episodeId: id, capCents: 1_600_000, proposedCents: 1_440_000 }),
  );
  const denied = await bill.post('/api/staff/management', {
    data: { action: 'approveWeek', id: draft.id },
    headers: at(reviewAt),
  });
  expect(denied.status()).toBe(403);
  await bill.dispose();

  const admin = await browserAs(browser, info, 'staff', STAFF.clinicalExec);
  await admin.setExtraHTTPHeaders(at(reviewAt));
  const page = await admin.newPage();
  await open(page, '/admin/reconciliation');
  const week = page.getByRole('region', { name: 'Week of ' + careWeek });
  await expect(week.getByText('80% NTE threshold reached.')).toBeVisible();
  await week.getByRole('button', { name: 'Approve and issue invoices' }).click();
  await expect(week.getByText('approved', { exact: true })).toBeVisible();
  await open(page, '/admin/reports');
  await expect(
    page.getByRole('row').filter({ hasText: 'INV-' + sent.code + '-' + careWeek }),
  ).toContainText('Rs 14,400');
  for (const [path, title] of [
    ['/admin/dashboard', 'Management dashboard'],
    ['/admin/configuration', 'Rates and configuration'],
    ['/admin/staff', 'Staff users'],
  ] as const) {
    await open(page, path);
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
  }
  await familyPage.reload();
  await expect(familyPage.getByText('Rs 0 available')).toBeVisible();
  await expect(
    familyPage.getByText('INV-' + sent.code + '-' + careWeek, { exact: false }),
  ).toBeVisible();
  await admin.close();
  const historical = await (await cc.get(details, { headers: at(startsAt) })).json();
  expect(historical.nte.spentCents).toBe(1_440_000);
  expect(await (await partner.request.get(partnerEndpoint)).json()).toEqual({
    organization: partnerName,
    tier: 'PREFERRED',
    points: 50,
    referrals: [{ ...submittedReferral, milestone: 'CARE_STARTED', outcome: 'ADMITTED' }],
  });
  await expect(partnerPage.getByText(name, { exact: true })).toHaveCount(0);
  await expect(
    partnerPage.getByText(nurse.displayName.split(' ')[0]!, { exact: false }),
  ).toHaveCount(0);
  await expect(partnerPage.getByText('Rs 14,400', { exact: false })).toHaveCount(0);
  await expect(partnerPage.getByText('INV-' + sent.code, { exact: false })).toHaveCount(0);
  await organization.getByRole('button', { name: 'Deactivate access' }).click();
  await expect(organization.getByRole('button', { name: 'Activate access' })).toBeVisible();
  expect((await partner.request.get(partnerEndpoint)).status()).toBe(401);
  await partner.close();
  await partnerAdmin.close();
  await cc.dispose();
  await nurse.api.dispose();
});
