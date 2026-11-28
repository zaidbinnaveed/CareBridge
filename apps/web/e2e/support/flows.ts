/** Multi-step flows over the API, for tests whose subject is a later step. */
import { expect, type APIRequestContext, type TestInfo } from '@playwright/test';
import { formatDateTime } from '../../lib/format';
import { BUSINESS_TZ, STAFF, apiAs, assignedShift, at, type TestNurse } from './world';

const POSITION_A = { lat: 40.7506, lng: -73.9972, accuracyM: 8 };

/** Clock in now and out at the shift's end (+ overrun), with the checklist done. */
export async function completeShift(
  info: TestInfo,
  nurse: TestNurse,
  opts: { overrunMin?: number } = {},
) {
  const shift = await assignedShift(info, nurse);
  const inR = await nurse.api.post(`/api/nurse/shifts/${shift.id}/clock-in`, {
    data: { position: POSITION_A },
  });
  expect(inR.status(), await inR.text()).toBe(200);
  for (const item of ['arrival-check', 'home-safety']) {
    expect((await nurse.api.post(`/api/nurse/shifts/${shift.id}/checklist/${item}`)).status()).toBe(
      200,
    );
  }
  const outAt = new Date(new Date(shift.endsAt).getTime() + (opts.overrunMin ?? 0) * 60_000);
  const outR = await nurse.api.post(`/api/nurse/shifts/${shift.id}/clock-out`, {
    data: { position: POSITION_A },
    headers: at(outAt),
  });
  expect(outR.status(), await outR.text()).toBe(200);
  return shift;
}

/** A submitted timesheet for a completed shift. */
export async function submittedTimesheet(info: TestInfo, nurse: TestNurse) {
  const shift = await completeShift(info, nurse);
  const created = await nurse.api.post('/api/nurse/timesheets', { data: { shiftId: shift.id } });
  expect(created.status(), await created.text()).toBe(201);
  const t = await created.json();
  const submitted = await nurse.api.post(`/api/nurse/timesheets/${t.id}/submit`);
  expect(submitted.status(), await submitted.text()).toBe(200);
  return {
    shift,
    timesheet: t as { id: string; clinicalMinutes: number; nonClinicalMinutes: number },
  };
}

/** Runs the whole approval chain (BR-10) through the staff API. */
export async function approveAll(
  info: TestInfo,
  timesheetId: string,
  steps: ('CLINICAL_EXEC' | 'OPS_EXEC')[],
) {
  const who = { CLINICAL_EXEC: STAFF.clinicalExec, OPS_EXEC: STAFF.opsExec } as const;
  for (const step of steps) {
    const api = await apiAs(info, 'staff', who[step]);
    const r = await api.post(`/api/staff/timesheets/${timesheetId}/decision`, {
      data: { step, decision: 'APPROVED' },
    });
    expect(r.status(), await r.text()).toBe(200);
    await api.dispose();
  }
  const cc = await apiAs(info, 'staff', STAFF.coordinator);
  const r = await cc.post(`/api/staff/timesheets/${timesheetId}/decision`, {
    data: { step: 'CC_FINAL', decision: 'APPROVED' },
  });
  expect(r.status(), await r.text()).toBe(200);
  return { cc, after: await r.json() };
}

export async function markDocumentationComplete(cc: APIRequestContext, shiftId: string) {
  const r = await cc.post(`/api/staff/shifts/${shiftId}/documentation`, {
    data: { complete: true },
  });
  expect(r.status(), await r.text()).toBe(200);
}

/** How the staff screens label a shift or timesheet time (business time zone). */
export const staffWhen = (iso: string) => formatDateTime(iso, BUSINESS_TZ);
