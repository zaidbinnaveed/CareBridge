import { describe, expect, it } from 'vitest';
import * as onboarding from './onboarding.ts';
import * as payouts from './payouts.ts';
import * as shifts from './shifts.ts';
import * as timesheets from './timesheets.ts';
import { HOUR, MIN, PDF, SITE_A, createHarness, type Harness } from '../test/harness.ts';
import { assignedShift } from '../test/flows.ts';

const SITE_B = { lat: 40.7317, lng: -73.9891, accuracyM: 5 };

/** A completed shift for `nurse`, clocked in on time and out `overrunMin` late. */
async function workShift(
  h: Harness,
  nurse: string,
  opts: { episode?: 0 | 1; overrunMin?: number } = {},
) {
  const shift = await assignedShift(h, nurse, { episode: opts.episode ?? 0 });
  const me = h.nurse(nurse);
  const site = opts.episode === 1 ? SITE_B : SITE_A;
  await shifts.clockIn(me, shift.id, site);
  for (const item of ['arrival-check', 'home-safety'])
    await shifts.tickChecklistItem(me, shift.id, item);
  h.advance(12 * HOUR + (opts.overrunMin ?? 0) * MIN);
  const out = await shifts.clockOut(me, shift.id, site);
  expect(out.ok).toBe(true);
  return shift;
}

describe('Acceptance 5 (N-5.x, BR-9, BR-10, BR-11): the timesheet approval chain', () => {
  it('Clinical Exec approval, Care Coordinator sign-off, documentation hold, then payable', async () => {
    const h = createHarness();
    const shift = await workShift(h, 'Bella', { overrunMin: 5 });
    const me = h.nurse('Bella');
    const draft = await h.audited(() => timesheets.createMyTimesheet(me, shift.id));
    // N-5.1: prefilled from clock events; RN defaults to clinical (assumption 6).
    expect(draft).toMatchObject({
      status: 'DRAFT',
      clinicalMinutes: 725,
      nonClinicalMinutes: 0,
      varianceMinutes: 5,
      editable: true,
    });
    await expect(
      timesheets.updateMyTimesheet(me, draft.id, { clinicalMinutes: 800, nonClinicalMinutes: 0 }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    await timesheets.updateMyTimesheet(me, draft.id, {
      clinicalMinutes: 600,
      nonClinicalMinutes: 125,
    });
    const submitted = await h.audited(() => timesheets.submitMyTimesheet(me, draft.id));
    expect(submitted.status).toBe('SUBMITTED');

    const cc = h.staff('CARE_COORDINATOR');
    const ce = h.staff('CLINICAL_EXEC');
    const oe = h.staff('OPS_EXEC');
    // CC final sign-off comes after the executive steps.
    await expect(
      timesheets.decideTimesheet(cc, draft.id, { step: 'CC_FINAL', decision: 'APPROVED' }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    // Ops Exec cannot approve clinical hours.
    await expect(
      timesheets.decideTimesheet(oe, draft.id, { step: 'CLINICAL_EXEC', decision: 'APPROVED' }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    let staffView = await h.audited(() =>
      timesheets.decideTimesheet(ce, draft.id, { step: 'CLINICAL_EXEC', decision: 'APPROVED' }),
    );
    expect(staffView).toMatchObject({
      status: 'IN_REVIEW',
      locked: true,
      availableSteps: ['OPS_EXEC'],
    });
    // N-5.4: locked after the first approval.
    await expect(
      timesheets.updateMyTimesheet(me, draft.id, { clinicalMinutes: 725, nonClinicalMinutes: 0 }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    await timesheets.decideTimesheet(oe, draft.id, {
      step: 'OPS_EXEC',
      decision: 'APPROVED',
    });
    staffView = await timesheets.decideTimesheet(cc, draft.id, {
      step: 'CC_FINAL',
      decision: 'APPROVED',
    });
    // BR-11: waits for the documentation flag.
    expect(staffView.status).toBe('HELD_FOR_DOCUMENTATION');
    await expect(
      timesheets.setFakeDocumentationFlag(h.staff('AUDITOR'), shift.id, true),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await h.audited(() => timesheets.setFakeDocumentationFlag(cc, shift.id, true));
    expect((await timesheets.getMyTimesheet(me, draft.id)).status).toBe('APPROVED');

    // Then it is payable: Bella's tax forms are complete, so the payout is Ready.
    const run = await h.audited(() => payouts.preparePayoutRun(h.staff('BILLING'), '2026-12-01'));
    expect(run.payouts).toEqual([
      expect.objectContaining({
        status: 'READY',
        holdReasons: [],
        totalCents: Math.round((5500 * 725) / 60),
      }),
    ]);
  });

  it('BR-9: variance beyond 15 minutes goes to Exception for the Care Coordinator', async () => {
    const h = createHarness();
    const shift = await workShift(h, 'Bella', { overrunMin: 40 });
    const me = h.nurse('Bella');
    const t = await timesheets.createMyTimesheet(me, shift.id);
    expect((await timesheets.submitMyTimesheet(me, t.id)).status).toBe('EXCEPTION');
    const task = h.store.t.tasks.all().find((x) => x.timesheetId === t.id);
    expect(task).toMatchObject({
      type: 'TIMESHEET_EXCEPTION',
      ownerId: h.staffId('CARE_COORDINATOR'),
    });
    await expect(
      timesheets.acceptTimesheetVariance(h.staff('CLINICAL_EXEC'), t.id),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const accepted = await h.audited(() =>
      timesheets.acceptTimesheetVariance(h.staff('CARE_COORDINATOR'), t.id),
    );
    expect(accepted.status).toBe('IN_REVIEW');
    expect(h.store.t.tasks.get(task!.id)?.status).toBe('DONE');
  });

  it('a returned timesheet clears earlier approvals and unlocks it for the nurse', async () => {
    const h = createHarness();
    const shift = await workShift(h, 'Bella');
    const me = h.nurse('Bella');
    const t = await timesheets.createMyTimesheet(me, shift.id);
    await timesheets.updateMyTimesheet(me, t.id, { clinicalMinutes: 700, nonClinicalMinutes: 20 });
    await timesheets.submitMyTimesheet(me, t.id);
    await timesheets.decideTimesheet(h.staff('CLINICAL_EXEC'), t.id, {
      step: 'CLINICAL_EXEC',
      decision: 'APPROVED',
    });
    const returned = await timesheets.decideTimesheet(h.staff('OPS_EXEC'), t.id, {
      step: 'OPS_EXEC',
      decision: 'RETURNED',
      note: 'Non-clinical minutes look high',
    });
    expect(returned).toMatchObject({
      status: 'EXCEPTION',
      exceptionReason: 'RETURNED',
      locked: false,
      approvedSteps: [],
    });
    const mine = await timesheets.getMyTimesheet(me, t.id);
    expect(mine).toMatchObject({ editable: true });
    expect(mine.approvals.at(-1)).toMatchObject({
      decision: 'RETURNED',
      note: 'Non-clinical minutes look high',
    });
    await timesheets.updateMyTimesheet(me, t.id, { clinicalMinutes: 720, nonClinicalMinutes: 0 });
    expect((await timesheets.submitMyTimesheet(me, t.id)).status).toBe('SUBMITTED');
  });
});

describe('Acceptance 6 (N-2.5, N-6.1 to N-6.3, BR-12): payouts', () => {
  async function approvedCnaShift(h: Harness) {
    const shift = await workShift(h, 'Bianca', { episode: 1 });
    const me = h.nurse('Bianca');
    const t = await timesheets.createMyTimesheet(me, shift.id);
    expect(t.nonClinicalMinutes).toBe(720); // CNA defaults to non-clinical.
    await timesheets.submitMyTimesheet(me, t.id);
    await timesheets.decideTimesheet(h.staff('OPS_EXEC'), t.id, {
      step: 'OPS_EXEC',
      decision: 'APPROVED',
    });
    await timesheets.decideTimesheet(h.staff('CARE_COORDINATOR'), t.id, {
      step: 'CC_FINAL',
      decision: 'APPROVED',
    });
    return { shift, t };
  }

  it('is held with a visible reason when tax forms are missing, and released once they are submitted', async () => {
    const h = createHarness();
    const { shift } = await approvedCnaShift(h);
    const run = await payouts.preparePayoutRun(h.staff('BILLING'), '2026-12-01');
    expect(run.payouts[0]).toMatchObject({
      status: 'HELD',
      holdReasons: ['DOCUMENTATION_INCOMPLETE', 'TAX_FORMS_INCOMPLETE'],
    });
    await timesheets.setFakeDocumentationFlag(h.staff('CARE_COORDINATOR'), shift.id, true);
    const mine = await payouts.listMyPayouts(h.nurse('Bianca'));
    expect(mine.payouts[0]?.holds).toEqual([
      {
        reason: 'TAX_FORMS_INCOMPLETE',
        message: expect.stringMatching(/tax forms are not complete/),
      },
    ]);
    expect(h.store.t.audit.all().some((a) => a.action === 'payout.list.viewed')).toBe(true);

    await onboarding.uploadTaxForm(
      h.nurse('Bianca'),
      { mimeType: 'application/pdf', sizeBytes: PDF.byteLength, filename: 'tax.pdf' },
      { body: PDF },
    );
    await h.audited(() =>
      onboarding.reviewTaxForms(h.staff('CLINICAL_EXEC'), h.nurseByName('Bianca')!.id, {
        decision: 'VERIFY',
      }),
    );
    const released = (await payouts.listMyPayouts(h.nurse('Bianca'))).payouts[0];
    expect(released).toMatchObject({ status: 'READY', holds: [] });
    // Stored, not computed on the fly (BR-12).
    expect(h.store.t.payouts.all()[0]?.holdReasons).toEqual([]);
  });

  it('release needs a currency (default PKR); the fake rail pays; the remittance PDF downloads', async () => {
    const h = createHarness();
    const { shift } = await approvedCnaShift(h);
    await timesheets.setFakeDocumentationFlag(h.staff('CARE_COORDINATOR'), shift.id, true);
    h.store.t.nurses.update(h.nurseByName('Bianca')!.id, { taxFormsComplete: true });
    await payouts.preparePayoutRun(h.staff('BILLING'), '2026-12-01');
    // Billing prepares but never releases.
    await expect(payouts.releasePayouts(h.staff('BILLING'), '2026-12-01')).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    // The currency defaults to PKR; if an admin clears it, release refuses.
    h.setSetting('money.currency', null);
    await expect(payouts.releasePayouts(h.staff('OPS_EXEC'), '2026-12-01')).rejects.toMatchObject({
      code: 'BLOCKED',
      message: expect.stringMatching(/currency/),
    });
    h.setSetting('money.currency', 'PKR');
    const sent = await h.audited(() => payouts.releasePayouts(h.staff('OPS_EXEC'), '2026-12-01'));
    expect(sent[0]?.railReference).toMatch(/^fake-rail-/);
    await h.audited(() => payouts.settleFakePayoutRail(h.staff('OPS_EXEC')));
    const paid = (await payouts.listMyPayouts(h.nurse('Bianca'))).payouts[0]!;
    expect(paid).toMatchObject({
      status: 'PAID',
      remittanceAvailable: true,
      totalCents: 2600 * 12,
    });
    const pdf = await payouts.getMyRemittancePdf(h.nurse('Bianca'), paid.id);
    const text = Buffer.from(pdf.body).toString('latin1');
    expect(text.startsWith('%PDF-1.4')).toBe(true);
    expect(text).toContain('Rs 312');
    expect(text).not.toMatch(/Walter|Example Avenue/); // pay only, no patient details
    // Acceptance 8: another nurse cannot download it.
    await expect(payouts.getMyRemittancePdf(h.nurse('Ben'), paid.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Acceptance 8: a nurse cannot read another nurse’s timesheets or pay', () => {
  it('every nurse read is scoped to the signed-in nurse', async () => {
    const h = createHarness();
    const shift = await workShift(h, 'Bella');
    const t = await timesheets.createMyTimesheet(h.nurse('Bella'), shift.id);
    const ben = h.nurse('Ben');
    await expect(timesheets.getMyTimesheet(ben, t.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      timesheets.updateMyTimesheet(ben, t.id, { clinicalMinutes: 720, nonClinicalMinutes: 0 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(timesheets.submitMyTimesheet(ben, t.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(timesheets.createMyTimesheet(ben, shift.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await timesheets.listMyTimesheets(ben)).toEqual([]);
    expect((await payouts.listMyPayouts(ben)).payouts).toEqual([]);
  });
});

/** Push seeded Bella's expiring licence out of the way so only the nurse under test alerts. */
function quietBella(h: Harness) {
  const bella = h.nurseByName('Bella')!;
  for (const c of h.store.t.credentials.all().filter((x) => x.nurseId === bella.id)) {
    h.store.t.credentials.update(c.id, {
      status: 'VERIFIED',
      expiresOn: new Date('2029-01-01T00:00:00Z'),
    });
  }
}

describe('Acceptance 7 (N-2.3, BR-3, BR-4, BR-14): expiry alerts and auto Bench Hold (time travel)', () => {
  it('alerts at 60, 30 and 14 days once each; on expiry Bench Hold and future assignments released', async () => {
    const h = createHarness();
    quietBella(h);
    const ben = h.nurseByName('Ben')!;
    const lic = h.store.t.credentials
      .all()
      .find((c) => c.nurseId === ben.id && c.type === 'LICENCE')!;
    // Licence expires 61 days from today (business time zone, Asia/Karachi).
    h.store.t.credentials.update(lic.id, { expiresOn: new Date('2027-01-31T00:00:00Z') });

    const start = h.now;
    const future = await assignedShift(h, 'Ben', { startInMs: 70 * 24 * HOUR });
    const current = await assignedShift(h, 'Ben', {
      startInMs: 61 * 24 * HOUR - 2 * HOUR,
      episode: 1,
    });
    const runAt = async (days: number) => {
      h.setNow(new Date(start.getTime() + days * 24 * HOUR));
      const { runCredentialExpiryReview } = await import('./credential-expiry.ts');
      return h.audited(() => runCredentialExpiryReview(h.system('credential-expiry')));
    };

    expect((await runAt(0)).alertsRecorded).toBe(0); // 61 days left
    const d60 = await runAt(1);
    expect(d60).toMatchObject({ alertsRecorded: 1, emailsSent: 1 });
    expect((await runAt(1)).alertsRecorded).toBe(0); // once per threshold
    expect((await runAt(31)).alertsRecorded).toBe(1);
    expect((await runAt(47)).alertsRecorded).toBe(1);
    expect((await runAt(50)).alertsRecorded).toBe(0);
    const alerts = await onboarding.getAlerts(h.nurse('Ben'));
    expect(
      alerts
        .filter((a) => a.kind === 'CREDENTIAL_EXPIRING')
        .map((a) => 'threshold' in a && a.threshold),
    ).toEqual([60, 30, 14]);
    expect(
      h.fakes.messaging.emailOutbox.filter((m) => m.to === 'ben.bench@nurse.test'),
    ).toHaveLength(3);

    const expiry = await runAt(61);
    expect(expiry.movedToBenchHold).toEqual([ben.id]);
    expect(h.nurseByName('Ben')).toMatchObject({
      stage: 'BENCH_HOLD',
      benchHoldSource: 'CREDENTIAL_EXPIRY',
    });
    const status = (id: string) =>
      h.store.t.assignments.all().find((a) => a.shiftId === id)?.status;
    expect(status(future.id)).toBe('RELEASED'); // BR-4: future released
    expect(status(current.id)).toBe('ASSIGNED'); // the current shift may finish
    const tasks = h.store.t.tasks.all().map((t) => t.type);
    expect(tasks).toEqual(expect.arrayContaining(['CREDENTIAL_IMPACT', 'RESTAFFING']));
    expect((await shifts.listMyShifts(h.nurse('Ben'))).map((s) => s.id)).toEqual([current.id]);
  });

  it('no email without consent, but the in-portal alert is still recorded (privacy #7)', async () => {
    const h = createHarness();
    quietBella(h);
    const ben = h.nurseByName('Ben')!;
    h.store.t.portalAccounts.update(ben.portalAccountId, { emailConsent: false });
    const lic = h.store.t.credentials
      .all()
      .find((c) => c.nurseId === ben.id && c.type === 'LICENCE')!;
    h.store.t.credentials.update(lic.id, { expiresOn: new Date('2027-01-20T00:00:00Z') });
    const { runCredentialExpiryReview } = await import('./credential-expiry.ts');
    const r = await runCredentialExpiryReview(h.system());
    expect(r).toMatchObject({ alertsRecorded: 1, emailsSent: 0 });
  });
});
