import { addDays, localDateInZone, payPeriodContaining } from '@carebridge/domain';
import { expect, test, type APIRequestContext } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { approveAll, markDocumentationComplete } from '../support/flows';
import {
  BUSINESS_TZ,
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

test('Phase 3 approves a care week from Phase 1 hours and Phase 2 terms, then reports the invoice', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const nurse = await newBenchNurse(info);
  const cc = await apiAs(info, 'staff', STAFF.coordinator);
  const ops = '/api/staff/operations';
  const seeded = (await (await cc.get('/api/staff/episodes')).json()) as {
    coordinatorId: string;
  }[];
  const name = unique('Review');
  const lead = await accept(cc, ops, {
    action: 'createLead',
    source: 'PHONE',
    contactName: name,
    contactEmail: 'payer@example.test',
    postalCode: '10001',
  });
  await accept(cc, ops, { action: 'contact', id: lead.id });
  const episode = await accept(cc, ops, {
    action: 'intake',
    id: lead.id,
    coordinatorId: seeded[0]!.coordinatorId,
    firstName: name,
    lastName: 'Example',
    payerFirstName: 'Test',
    payerLastName: 'Payer',
    payerEmail: 'payer@example.test',
    addressLine1: '54 Example Avenue',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    smsConsent: false,
    emailConsent: false,
  });
  const id = episode.id as string;
  const details = '/api/staff/operations/episodes/' + id;
  await accept(cc, '/api/dev/operations', { action: 'assessment', id });
  await accept(cc, ops, { action: 'assessment', id, complexity: 'GREEN' });
  await accept(cc, ops, { action: 'quote', id, tier: 'RN', weeklyHours: 8, capCents: 1_440_000 });
  await accept(cc, ops, { action: 'send', id });
  const sent = await (await cc.get(details)).json();
  const signing = await cc.post('/api/dev/fake-esign/' + sent.agreements[0].envelopeId, {
    form: { decision: 'sign' },
    maxRedirects: 0,
  });
  expect(signing.status()).toBe(303);
  await accept(cc, '/api/dev/operations', {
    action: 'fund',
    id,
    amountCents: 1_440_000,
    reference: randomUUID(),
  });
  await accept(cc, ops, { action: 'activate', id });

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
  await admin.close();
  const historical = await (await cc.get(details, { headers: at(startsAt) })).json();
  expect(historical.nte.spentCents).toBe(1_440_000);
  await cc.dispose();
  await nurse.api.dispose();
});
