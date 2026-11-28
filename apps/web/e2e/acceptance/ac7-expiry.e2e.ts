import { expect, test } from '@playwright/test';
import {
  STAFF,
  apiAs,
  assignedShift,
  browserAs,
  businessDate,
  newBenchNurse,
  open,
} from '../support/world';

const DAY = 86_400_000;

/**
 * Acceptance criterion 7 (N-2.3, N-2.4, BR-3, BR-4, BR-14): expiry alerts
 * arrive at 60, 30 and 14 days (time travel); on expiry the nurse moves to
 * Bench Hold and future assignments are released.
 */
test('AC-7 expiry alerts at 60, 30 and 14 days; on expiry Bench Hold and future assignments released', async ({
  browser,
}, info) => {
  test.setTimeout(150_000);
  const start = new Date();
  // The licence expires 61 days from today in the business time zone.
  const nurse = await newBenchNurse(info, {
    expiries: { licence: businessDate(61, start) },
    emailConsent: true,
  });
  const future = await assignedShift(info, nurse, { startInMin: 70 * 24 * 60 });
  const current = await assignedShift(info, nurse, { startInMin: 61 * 24 * 60 - 60, episode: 1 });

  const staff = await apiAs(info, 'staff', STAFF.opsExec);
  const runAt = async (days: number) => {
    const r = await staff.post('/api/test/jobs/credential-expiry/run', {
      data: {
        asOf: new Date(start.getTime() + days * DAY).toISOString(),
        params: { nurseIds: [nurse.id] },
      },
    });
    expect(r.status(), await r.text()).toBe(200);
    return (await r.json()).summary as {
      alertsRecorded: number;
      emailsSent: number;
      movedToBenchHold: string[];
    };
  };

  expect(await runAt(0)).toMatchObject({ alertsRecorded: 0 });
  expect(await runAt(1)).toMatchObject({ alertsRecorded: 1, emailsSent: 1 }); // 60 days
  expect(await runAt(1)).toMatchObject({ alertsRecorded: 0 }); // once per threshold
  expect(await runAt(31)).toMatchObject({ alertsRecorded: 1, emailsSent: 1 }); // 30 days
  expect(await runAt(47)).toMatchObject({ alertsRecorded: 1, emailsSent: 1 }); // 14 days
  expect(await runAt(55)).toMatchObject({ alertsRecorded: 0 });

  // In the portal: the three reminders on the home screen; and by email (consent recorded).
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse');
  for (const t of [60, 30, 14]) {
    await expect(
      page.getByText(new RegExp(`Your Nursing licence expires on .*\\(${t}-day reminder\\)`)),
    ).toBeVisible();
  }
  const mail = await (
    await page.request.get(`/api/test/outbox?to=${encodeURIComponent(nurse.email)}`)
  ).json();
  expect(mail.filter((m: { subject: string }) => m.subject.includes('LICENCE'))).toHaveLength(3);

  // Expiry day: Bench Hold, the future shift released, the current shift kept.
  expect(await runAt(61)).toMatchObject({ movedToBenchHold: [nurse.id] });
  await open(page, '/nurse');
  await expect(page.getByText('You are on Bench Hold', { exact: true })).toBeVisible();
  await open(page, '/nurse/status');
  await expect(page.getByText(/full re-credentialing/).first()).toBeVisible();
  const shifts = (await (await page.request.get('/api/nurse/shifts')).json()) as { id: string }[];
  expect(shifts.map((s) => s.id)).toContain(current.id);
  expect(shifts.map((s) => s.id)).not.toContain(future.id);

  // A credential-impact Task and a re-staffing Task for the coordinator (BR-3, BR-4).
  const tasks = (await (await staff.get('/api/staff/tasks?open=1')).json()) as {
    type: string;
    nurseId: string | null;
  }[];
  const mine = tasks.filter((t) => t.nurseId === nurse.id).map((t) => t.type);
  expect(mine).toEqual(expect.arrayContaining(['CREDENTIAL_IMPACT', 'RESTAFFING']));
  await ctx.close();
});
