import { expect, test } from '@playwright/test';
import { STAFF, apiAs, assignedShift, browserAs, newBenchNurse, open } from '../support/world';

interface Entry {
  action: string;
  entityType: string;
  entityId: string | null;
  actorType: string;
  actorStaffId: string | null;
  actorPortalAccountId: string | null;
  after: unknown;
}

/**
 * Acceptance criterion 9 (privacy boundary #5): every write appears in the
 * audit log. A flow of writes by the nurse, staff and the system is performed
 * over HTTP; the Auditor then finds an entry for each one. (The unit harness
 * additionally fails any service call that writes without auditing.)
 */
test('AC-9 every write appears in the audit log', async ({ browser }, info) => {
  test.setTimeout(150_000);
  const nurse = await newBenchNurse(info);
  const shift = await assignedShift(info, nurse, { startInMin: 5 });
  const pos = { lat: 40.7506, lng: -73.9972, accuracyM: 5 };
  expect((await nurse.api.get(`/api/nurse/shifts/${shift.id}`)).status()).toBe(200);
  expect(
    (
      await nurse.api.post(`/api/nurse/shifts/${shift.id}/clock-in`, { data: { position: pos } })
    ).status(),
  ).toBe(200);
  expect(
    (await nurse.api.post(`/api/nurse/shifts/${shift.id}/checklist/arrival-check`)).status(),
  ).toBe(200);
  const message = await nurse.api.post(`/api/nurse/channels/${shift.episodeId}/messages`, {
    data: { body: 'Gate code changed' },
  });
  expect(message.status()).toBe(201);
  const messageId = (await message.json()).id as string;
  expect(
    (await nurse.api.patch('/api/nurse/me', { data: { phone: '+1 555 0199' } })).status(),
  ).toBe(200);

  const auditor = await apiAs(info, 'staff', STAFF.auditor);
  const log = (await (await auditor.get('/api/staff/audit?limit=1000')).json()) as Entry[];
  const signUp = log.find((e) => e.action === 'auth.signUp' && e.entityId === nurse.id);
  expect(signUp?.actorPortalAccountId).toBeTruthy();
  const account = signUp?.actorPortalAccountId as string;

  // The nurse's own writes (and sensitive reads), by actor.
  const byNurse = new Set(
    log.filter((e) => e.actorPortalAccountId === account).map((e) => e.action),
  );
  for (const action of [
    'auth.signUp',
    'account.email.verified',
    'auth.testSession.issued',
    'credential.document.uploaded',
    'agreement.envelope.created',
    'shift.address.viewed',
    'clock.in',
    'shift.status.changed',
    'checklist.item.completed',
    'channel.message.posted',
    'nurse.contact.updated',
  ]) {
    expect(byNurse, action).toContain(action);
  }
  expect(
    log.filter(
      (e) => e.actorPortalAccountId === account && e.action === 'credential.document.uploaded',
    ),
  ).toHaveLength(4);
  expect(log.some((e) => e.action === 'channel.message.posted' && e.entityId === messageId)).toBe(
    true,
  );

  // Staff and system writes about this nurse, by subject.
  const aboutNurse = log.filter(
    (e) => e.entityId === nurse.id || JSON.stringify(e.after ?? null).includes(nurse.id),
  );
  const staffActions = aboutNurse.map((e) => e.action);
  expect(staffActions.filter((a) => a === 'credential.verified')).toHaveLength(4);
  for (const action of [
    'agreement.envelope.synced',
    'nurse.stage.DOCUMENTS_UPLOADED',
    'nurse.stage.CREDENTIALS_VERIFIED',
    'nurse.stage.AGREEMENTS_SIGNED',
    'nurse.hourlyRate.set',
    'shift.assigned',
  ]) {
    expect(staffActions, action).toContain(action);
  }
  expect(log.some((e) => e.action === 'shift.created' && e.entityId === shift.id)).toBe(true);

  // Only the Auditor reads the log; the Auditor's screen shows it.
  const exec = await apiAs(info, 'staff', STAFF.clinicalExec);
  expect((await exec.get('/api/staff/audit')).status()).toBe(403);
  const ctx = await browserAs(browser, info, 'staff', STAFF.auditor);
  const page = await ctx.newPage();
  await open(page, '/admin/audit');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  await expect(page.getByText('shift.assigned').first()).toBeVisible();
  await ctx.close();
});
