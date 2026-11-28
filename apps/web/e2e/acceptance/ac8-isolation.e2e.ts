import { expect, test } from '@playwright/test';
import { approveAll, markDocumentationComplete, submittedTimesheet } from '../support/flows';
import {
  STAFF,
  apiAs,
  assignedShift,
  browserAs,
  businessDate,
  newBenchNurse,
  open,
} from '../support/world';

/**
 * Acceptance criterion 8 (N-1.1): a nurse cannot read another nurse's profile,
 * shifts, timesheets or pay, on any endpoint (the unit suite checks every
 * route file; this runs the same checks over HTTP against the live server).
 */
test('AC-8 a nurse cannot read another nurse’s profile, shifts, timesheets or pay', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const a = await newBenchNurse(info, { taxForms: true });
  const b = await newBenchNurse(info);
  const { shift: done, timesheet } = await submittedTimesheet(info, a);
  const { cc } = await approveAll(info, timesheet.id, ['CLINICAL_EXEC']);
  await markDocumentationComplete(cc, done.id);
  const billing = await apiAs(info, 'staff', STAFF.billing);
  await billing.post('/api/staff/payouts', {
    data: { periodContaining: businessDate(0, new Date(done.startsAt)) },
  });
  const current = await assignedShift(info, a, { startInMin: 3 * 24 * 60 });
  const payout = (
    (await (await a.api.get('/api/nurse/payouts')).json()).payouts as { id: string }[]
  )[0]!;
  const secrets = [
    a.id,
    a.email,
    `${a.displayName} Tester`,
    done.id,
    current.id,
    timesheet.id,
    payout.id,
    '100 Example Street',
  ];

  const pos = { lat: 40.7506, lng: -73.9972, accuracyM: 5 };
  const targeted: [string, string, unknown?][] = [
    ['GET', `/api/nurse/shifts/${current.id}`],
    ['POST', `/api/nurse/shifts/${current.id}/clock-in`, { position: pos }],
    ['POST', `/api/nurse/shifts/${current.id}/clock-out`, { position: pos }],
    ['POST', `/api/nurse/shifts/${current.id}/checklist/arrival-check`],
    [
      'POST',
      `/api/nurse/shifts/${current.id}/geo-exceptions`,
      { kind: 'IN', position: pos, reason: 'x' },
    ],
    ['GET', `/api/nurse/channels/${current.episodeId}/messages`],
    ['POST', `/api/nurse/channels/${current.episodeId}/messages`, { body: 'hello' }],
    ['POST', '/api/nurse/timesheets', { shiftId: done.id }],
    ['GET', `/api/nurse/timesheets/${timesheet.id}`],
    [
      'PATCH',
      `/api/nurse/timesheets/${timesheet.id}`,
      { clinicalMinutes: 1, nonClinicalMinutes: 0 },
    ],
    ['POST', `/api/nurse/timesheets/${timesheet.id}/submit`],
    ['GET', `/api/nurse/payouts/${payout.id}/remittance.pdf`],
  ];
  for (const [method, path, data] of targeted) {
    const r = await b.api.fetch(path, { method, ...(data !== undefined ? { data } : {}) });
    expect(r.status(), `${method} ${path}`).toBe(404);
    const text = await r.text();
    for (const s of secrets) expect(text, `${method} ${path}`).not.toContain(s);
  }

  for (const path of [
    '/api/nurse/me',
    '/api/nurse/onboarding',
    '/api/nurse/credentials',
    '/api/nurse/alerts',
    '/api/nurse/shifts',
    '/api/nurse/channels',
    '/api/nurse/timesheets',
    '/api/nurse/payouts',
  ]) {
    const r = await b.api.get(path);
    expect(r.status(), path).toBe(200);
    const text = await r.text();
    for (const s of secrets) expect(text, path).not.toContain(s);
  }

  // And through the screens: nurse B opening nurse A's shift gets "Not found".
  const ctx = await browserAs(browser, info, 'nurse', b.email);
  const page = await ctx.newPage();
  await open(page, `/nurse/shifts/${current.id}`);
  await expect(page.getByText('This item does not exist or is not assigned to you.')).toBeVisible();
  await expect(page.getByText('100 Example Street')).toHaveCount(0);
  await ctx.close();
});
