import { expect, test } from '@playwright/test';
import {
  FAR_A,
  STAFF,
  apiAs,
  assignedShift,
  browserAs,
  newBenchNurse,
  open,
} from '../support/world';

/**
 * Acceptance criterion 3 (N-4.1, N-4.5, BR-7): clock-in fails outside the
 * geofence; an exception request creates a Task; staff approval records the
 * clock event.
 */
test('AC-3 clock-in fails outside the geofence, the exception creates a Task, approval records the clock event', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);
  const shift = await assignedShift(info, nurse, { startInMin: 5 });

  const ctx = await browserAs(browser, info, 'nurse', nurse.email, { geolocation: FAR_A });
  const page = await ctx.newPage();
  await open(page, `/nurse/shifts/${shift.id}/clock`);
  await page.getByRole('button', { name: 'Clock in now' }).click();
  await expect(page.getByText('Clock-in refused')).toBeVisible();
  await expect(
    page.getByText(/You are outside the service address area\. Your device is about \d+ m away/),
  ).toBeVisible();

  await page
    .getByLabel('What happened')
    .fill('GPS puts me in the next block; I am at the side entrance.');
  await page.getByRole('button', { name: 'Request geolocation exception' }).click();
  await expect(page.getByText('Exception requested')).toBeVisible();

  // The coordinator gets a Task and reviews the exception in the Operations screens.
  const staff = await browserAs(browser, info, 'staff', STAFF.coordinator);
  const ops = await staff.newPage();
  await open(ops, '/ops');
  await expect(
    ops.getByRole('region', {
      name: new RegExp(`Task: Geolocation exception: ${nurse.displayName} clock-in`),
    }),
  ).toBeVisible();
  await open(ops, '/ops/geo-exceptions');
  const pending = ops.getByRole('region', { name: `Geolocation exception: ${nurse.displayName}` });
  await pending.getByRole('button', { name: 'Approve' }).click();
  await expect(pending).toHaveCount(0);
  await staff.close();

  // The clock event is recorded: the nurse is clocked in.
  await open(page, `/nurse/shifts/${shift.id}`);
  await expect(page.getByText('In progress')).toBeVisible();
  await expect(page.getByText(/Clocked in: (?!not yet)/)).toBeVisible();
  const api = await apiAs(info, 'staff', STAFF.coordinator);
  const shifts = (await (await api.get('/api/staff/shifts')).json()) as {
    id: string;
    clockedInAt: string | null;
  }[];
  expect(shifts.find((s) => s.id === shift.id)?.clockedInAt).not.toBeNull();
  await ctx.close();
});
