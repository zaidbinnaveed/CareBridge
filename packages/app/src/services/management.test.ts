import { createHash, randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { contextFor } from '../app.ts';
import { staffPrincipal } from '../context.ts';
import { resolveSession } from '../auth/service.ts';
import { InMemoryJobScheduler } from '../jobs/scheduler.ts';
import { registerPhase3Jobs } from '../jobs/definitions.ts';
import { createHarness, FAR_A, HOUR, TEST_STORAGE, type Harness } from '../test/harness.ts';
import * as management from './management.ts';
import * as operations from './operations.ts';
import * as shifts from './shifts.ts';

async function activeEpisode(h: Harness, capCents = 1_440_000, depositCents = 3_000_000) {
  const cc = h.staff('CARE_COORDINATOR');
  const lead = await operations.execute(cc, {
    action: 'createLead',
    source: 'PHONE',
    contactName: 'Demo payer',
    contactEmail: 'demo@example.test',
    postalCode: '10001',
  });
  await operations.execute(cc, { action: 'contact', id: lead.id });
  const { id } = await operations.execute(cc, {
    action: 'intake',
    id: lead.id,
    coordinatorId: h.staffId('CARE_COORDINATOR'),
    firstName: 'Demo',
    lastName: 'Member',
    payerFirstName: 'Demo',
    payerLastName: 'Payer',
    payerEmail: 'demo@example.test',
    addressLine1: '42 Example Lane',
    city: 'Sampletown',
    region: 'NY',
    latitude: 40.7506,
    longitude: -73.9972,
    emailConsent: false,
    smsConsent: false,
  });
  await operations.simulateVendor(cc, { action: 'assessment', id });
  await operations.execute(cc, { action: 'assessment', id, complexity: 'GREEN' });
  await operations.execute(cc, { action: 'quote', id, tier: 'RN', weeklyHours: 8, capCents });
  await operations.execute(cc, { action: 'send', id });
  const { agreements } = await operations.getEpisode(cc, id);
  const envelopeId = agreements[0]!.envelopeId!;
  h.fakes.eSignature.simulateSigned(envelopeId);
  await operations.syncCommercialEnvelope(h.system('signing'), envelopeId);
  await operations.simulateVendor(cc, {
    action: 'fund',
    id,
    amountCents: depositCents,
    reference: randomUUID(),
  });
  await operations.execute(cc, { action: 'activate', id });
  return id;
}

async function workedShift(h: Harness, episodeId: string, offsetHours: number) {
  const cc = h.staff('CARE_COORDINATOR');
  const now = +h.now;
  const shift = await shifts.createShift(cc, {
    episodeId,
    roleTier: 'RN',
    replacementRequired: false,
    startsAt: new Date(now + offsetHours * HOUR).toISOString(),
    endsAt: new Date(now + (offsetHours + 8) * HOUR).toISOString(),
  });
  const [nurse] = await h.tables.nurses.all();
  await h.tables.shifts.update(shift.id, { status: 'COMPLETED', documentationComplete: true });
  await h.deps.repos.timesheets.insert({
    shiftId: shift.id,
    nurseId: nurse!.id,
    clinicalMinutes: 480,
    nonClinicalMinutes: 0,
    surchargeTags: [],
    status: 'APPROVED',
    exceptionReason: null,
    varianceMinutes: 0,
    submittedAt: h.now,
    lockedAt: h.now,
  });
  return shift;
}

it('reconciles Phase 1 hours with locked Phase 2 terms, blocks NTE, and invoices exactly once', async () => {
  const h = await createHarness(new Date('2026-12-01T03:00:00Z'));
  const id = await activeEpisode(h);
  const cc = h.staff('CARE_COORDINATOR');
  const ce = h.staff('CLINICAL_EXEC');
  const oe = h.staff('OPS_EXEC');
  const billing = h.staff('BILLING');
  await workedShift(h, id, 1);
  const overflow = await workedShift(h, id, 25);

  const table = (await h.deps.repos.operations.rateTables.find({ status: 'ACTIVE' }))[0]!;
  const change = await management.execute(ce, {
    action: 'propose',
    change: {
      kind: 'rate',
      tableId: table.id,
      effectiveOn: '2026-12-02',
      hourly: { RN: 210_000, LPN: 160_000, CNA: 100_000 },
      meteredUnitCents: 51_000,
    },
  });
  expect(change).toMatchObject({ status: 'PROPOSED' });
  await expect(
    management.execute(ce, { action: 'reviewChange', id: change.id, approve: true }),
  ).rejects.toThrow(/config.approve/);
  await management.execute(oe, { action: 'reviewChange', id: change.id, approve: true });
  expect((await operations.getEpisode(cc, id)).rateSheet?.lines.hourlyCents).toBe(180_000);
  expect(
    (await h.deps.repos.operations.rateVersions.find({ rateTableId: table.id })).map(
      (row) => row.version,
    ),
  ).toEqual([1, 2]);

  const scheduler = new InMemoryJobScheduler(h.deps);
  registerPhase3Jobs(scheduler);
  const earlyAlert = h.now;
  expect(await scheduler.runNow('weekly-nte-monitor')).toMatchObject({
    ok: true,
    summary: { notifications: 1 },
  });
  expect(await scheduler.runNow('weekly-nte-monitor')).toMatchObject({
    ok: true,
    summary: { notifications: 0 },
  });
  h.setNow(new Date('2026-12-07T03:00:00Z'));
  expect(await scheduler.runNow('monday-reconciliation')).toMatchObject({
    ok: true,
    summary: { status: 'DRAFT', start: '2026-11-30' },
  });
  const [draft] = await management.listReconciliations(billing);
  expect(draft?.summary?.episodes[0]).toMatchObject({
    proposedCents: 2_880_000,
    blockers: ['Proposed charges exceed the signed weekly not-to-exceed cap'],
  });
  await expect(management.execute(oe, { action: 'approveWeek', id: draft!.id })).rejects.toThrow(
    /delegated/,
  );
  await expect(management.execute(ce, { action: 'approveWeek', id: draft!.id })).rejects.toThrow(
    /blockers/,
  );
  await expect(management.listReconciliations(cc)).rejects.toThrow(/management.view/);

  await h.tables.shifts.update(overflow.id, { status: 'CANCELLED' });
  await expect(management.execute(ce, { action: 'approveWeek', id: draft!.id })).rejects.toThrow(
    /refresh the draft/i,
  );
  await management.execute(billing, { action: 'prepare', date: '2026-11-30' });
  await management.execute(ce, { action: 'delegate', id: h.staffId('OPS_EXEC'), days: 7 });
  const approval = { action: 'approveWeek', id: draft!.id } as const;
  const failingLedger = {
    ...ce,
    repos: {
      ...ce.repos,
      operations: {
        ...ce.repos.operations,
        ledger: {
          ...ce.repos.operations.ledger,
          insert: async () => {
            throw new Error('Simulated ledger write failure');
          },
        },
      },
    },
  };
  await expect(management.execute(failingLedger, approval)).rejects.toThrow(/ledger write failure/);
  expect((await management.invoiceReport(ce)).invoices).toEqual([]);
  expect((await management.listReconciliations(ce))[0]?.status).toBe('DRAFT');
  await Promise.all([management.execute(oe, approval), management.execute(ce, approval)]);
  const { invoices } = await management.invoiceReport(h.staff('AUDITOR'));
  expect(invoices).toMatchObject([{ totalCents: 1_440_000, start: '2026-11-30' }]);
  const [wallet] = await h.deps.repos.operations.wallets.find({ episodeId: id });
  expect(
    await h.deps.repos.operations.ledger.find({ walletId: wallet!.id, kind: 'DRAWDOWN' }),
  ).toHaveLength(1);
  expect((await h.deps.repos.operations.caps.find({ episodeId: id }))[0]?.notifiedAt).toEqual(
    earlyAlert,
  );
  expect(await h.deps.repos.tasks.list({ ownerId: h.staffId('CARE_COORDINATOR') })).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ episodeId: id, title: 'Review weekly NTE threshold' }),
    ]),
  );
  expect((await operations.getEpisode(cc, id)).nte.spentCents).toBe(0);
  h.setNow(new Date('2026-12-06T03:00:00Z'));
  expect((await operations.getEpisode(cc, id)).nte.spentCents).toBe(1_440_000);
  if (TEST_STORAGE === 'postgres') {
    await expect(
      h.deps.repos.management.reconciliations.update(draft!.id, { status: 'DRAFT' }),
    ).rejects.toThrow(/check constraint/);
  }
}, 60_000);

it('links approved configuration to intake and scopes staff provisioning and access changes', async () => {
  const h = await createHarness();
  const oe = h.staff('OPS_EXEC');
  const ce = h.staff('CLINICAL_EXEC');
  const billing = h.staff('BILLING');
  const change = {
    action: 'propose',
    change: { kind: 'coverage', postalCode: '75500', active: false },
  } as const;
  await expect(management.execute(billing, change)).rejects.toThrow(/config.edit/);
  expect(await management.execute(oe, change)).toMatchObject({ status: 'APPLIED' });
  expect(await h.deps.repos.operations.postalCodes.find({ postalCode: '75500' })).toMatchObject([
    { active: false },
  ]);
  const setting = await management.execute(oe, {
    action: 'propose',
    change: { kind: 'setting', key: 'nte.notifyThresholdPct', value: 75 },
  });
  await management.execute(ce, { action: 'reviewChange', id: setting.id, approve: true });
  expect(
    (await h.deps.repos.settings.list()).find((row) => row.key === 'nte.notifyThresholdPct')?.value,
  ).toBe(75);

  const input = {
    action: 'provision',
    firstName: 'New',
    lastName: 'Coordinator',
    email: 'new@example.test',
    password: 'test password for provisioning',
    roles: ['CARE_COORDINATOR'],
  } as const;
  await expect(management.execute(oe, { ...input, roles: ['CLINICAL_EXEC'] })).rejects.toThrow(
    /delegate/,
  );
  const staff = await management.execute(oe, { ...input, roles: ['CARE_COORDINATOR'] });
  const account = await h.deps.repos.staffUsers.get(staff.id);
  expect(account).toMatchObject({ email: input.email, status: 'ACTIVE', mfaEnabledAt: null });
  expect(account?.passwordHash).toBeTruthy();
  expect(JSON.stringify(await management.listStaff(ce))).not.toContain('passwordHash');
  await expect(
    management.execute(ce, {
      action: 'updateStaff',
      id: h.staffId('CLINICAL_EXEC'),
      roles: ['AUDITOR'],
      active: false,
    }),
  ).rejects.toThrow(/another executive/i);
  await management.execute(ce, {
    action: 'updateStaff',
    id: staff.id,
    roles: ['CARE_COORDINATOR'],
    active: false,
  });
  expect((await h.deps.repos.staffUsers.get(staff.id))?.status).toBe('DISABLED');
}, 60_000);

it('blocks reconciliation while Phase 1 is reviewing a clock-in claim on a Phase 2 episode', async () => {
  const h = await createHarness(new Date('2026-12-01T03:00:00Z'));
  const episodeId = await activeEpisode(h);
  const ce = h.staff('CLINICAL_EXEC');
  const cc = h.staff('CARE_COORDINATOR');
  const nurse = (await h.tables.nurses.all()).find(
    (row) => row.stage === 'BENCH_APPROVED' && row.roleTier === 'RN',
  )!;
  const scheduled = await shifts.createShift(cc, {
    episodeId,
    roleTier: 'RN',
    replacementRequired: false,
    startsAt: h.now.toISOString(),
    endsAt: new Date(+h.now + 8 * HOUR).toISOString(),
  });
  await shifts.assignShift(cc, scheduled.id, {
    nurseId: nurse.id,
    acknowledgeFatigueWarning: true,
  });
  const exception = await shifts.requestGeoException(
    await h.nurse(nurse.displayName),
    scheduled.id,
    {
      kind: 'IN',
      position: FAR_A,
      reason: 'The arrival location pin drifted',
    },
  );
  expect((await h.tables.shifts.get(scheduled.id))?.status).toBe('SCHEDULED');
  h.setNow(new Date('2026-12-07T03:00:00Z'));
  const prep = { action: 'prepare', date: '2026-11-30' } as const;
  const draft = await management.execute(ce, prep);
  const approval = { action: 'approveWeek', id: draft.id } as const;
  const [review] = await management.listReconciliations(ce);
  expect(review?.summary?.episodes[0]?.blockers).toEqual([
    expect.stringMatching(/pending geolocation exception/),
  ]);
  await expect(management.execute(ce, approval)).rejects.toThrow(/blockers/);

  await shifts.reviewGeoException(cc, exception.id, 'REJECTED');
  await expect(management.execute(ce, approval)).rejects.toThrow(/refresh the draft/i);
  await management.execute(ce, prep);
  expect(await management.execute(ce, approval)).toMatchObject({ status: 'APPROVED' });
  expect((await management.invoiceReport(ce)).invoices).toEqual([]);
}, 60_000);

it('blocks insufficient funds, rejects expired backup approval, and keeps a rejected draft unposted', async () => {
  const h = await createHarness(new Date('2026-12-01T03:00:00Z'));
  const id = await activeEpisode(h, 3_000_000, 1_440_000);
  const ce = h.staff('CLINICAL_EXEC');
  const oe = h.staff('OPS_EXEC');
  const cc = h.staff('CARE_COORDINATOR');
  await workedShift(h, id, 1);
  await workedShift(h, id, 25);
  h.setNow(new Date('2026-12-07T03:00:00Z'));
  const prep = { action: 'prepare', date: '2026-12-02' } as const;
  const draft = await management.execute(ce, prep);
  const approval = { action: 'approveWeek', id: draft.id } as const;
  const [review] = await management.listReconciliations(ce);
  expect(review?.summary?.episodes[0]?.blockers).toEqual([
    'Funded retainer does not cover the proposed invoice',
  ]);
  await expect(management.execute(ce, approval)).rejects.toThrow(/blockers/);
  await management.execute(ce, { action: 'delegate', id: h.staffId('OPS_EXEC'), days: 1 });
  h.advance(24 * HOUR);
  await expect(management.execute(oe, approval)).rejects.toThrow(/delegated/);
  await management.execute(ce, {
    action: 'rejectWeek',
    id: draft.id,
    note: 'Confirm funds before posting',
  });
  expect((await management.invoiceReport(ce)).invoices).toEqual([]);
  await operations.simulateVendor(cc, {
    action: 'fund',
    id,
    amountCents: 1_440_000,
    reference: randomUUID(),
  });
  await expect(management.execute(ce, approval)).rejects.toThrow(/prepare a new draft/i);
  await management.execute(ce, prep);
  await management.execute(ce, approval);
  expect((await management.invoiceReport(ce)).invoices).toMatchObject([{ totalCents: 2_880_000 }]);
}, 60_000);

it('applies a delayed Sunday signature to open weeks and preserves the cap of an approved week', async () => {
  const h = await createHarness(new Date('2026-12-01T03:00:00Z'));
  const id = await activeEpisode(h);
  const ce = h.staff('CLINICAL_EXEC');
  const cc = h.staff('CARE_COORDINATOR');
  const capOn = async (date: string) =>
    (
      await h.deps.repos.operations.caps.find({
        episodeId: id,
        weekStart: new Date(date + 'T00:00:00Z'),
      })
    )[0];
  h.setNow(new Date('2026-12-06T18:59:00Z'));
  await operations.execute(cc, {
    action: 'changeOrder',
    id,
    tier: 'RN',
    weeklyHours: 8,
    capCents: 2_100_000,
  });
  const firstOrder = (await operations.getEpisode(cc, id)).changeOrders[0]!.envelopeId!;
  h.fakes.eSignature.simulateSigned(firstOrder);
  h.advance(HOUR);
  await h.deps.repos.operations.caps.insert({
    episodeId: id,
    weekStart: new Date('2026-12-07T00:00:00Z'),
    capCents: 1_440_000,
    notifyThresholdPct: 80,
    notifiedAt: null,
  });
  await operations.syncCommercialEnvelope(h.system('delayed-signature'), firstOrder);
  expect((await capOn('2026-11-30'))?.capCents).toBe(2_100_000);
  expect((await capOn('2026-12-07'))?.capCents).toBe(2_100_000);

  h.setNow(new Date('2026-12-13T18:59:00Z'));
  await operations.execute(cc, {
    action: 'changeOrder',
    id,
    tier: 'RN',
    weeklyHours: 8,
    capCents: 2_200_000,
  });
  const secondOrder = (await operations.getEpisode(cc, id)).changeOrders.at(-1)!.envelopeId!;
  h.fakes.eSignature.simulateSigned(secondOrder);
  h.advance(HOUR);
  const draft = await management.execute(ce, { action: 'prepare', date: '2026-12-08' });
  await management.execute(ce, { action: 'approveWeek', id: draft.id });
  await operations.syncCommercialEnvelope(h.system('delayed-signature'), secondOrder);
  expect((await capOn('2026-12-07'))?.capCents).toBe(2_100_000);
  expect((await operations.getEpisode(cc, id)).nte.capCents).toBe(2_200_000);
}, 60_000);

it('transfers open Operations work before revoking the previous coordinator session', async () => {
  const h = await createHarness();
  const episodeId = await activeEpisode(h);
  const ce = h.staff('CLINICAL_EXEC');
  const outgoing = h.staff('CARE_COORDINATOR');
  const oldStaffId = h.staffId('CARE_COORDINATOR');
  const replacement = await management.execute(ce, {
    action: 'provision',
    firstName: 'Replacement',
    lastName: 'Coordinator',
    email: 'replacement@example.test',
    password: 'fixture onboarding passphrase',
    roles: ['CARE_COORDINATOR'],
  });
  const token = randomUUID();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  await h.deps.repos.staffSessions.insert({
    accountId: oldStaffId,
    tokenHash,
    mfaVerifiedAt: h.now,
    createdAt: h.now,
    lastSeenAt: h.now,
    expiresAt: new Date(+h.now + HOUR),
    revokedAt: null,
    ipAddress: null,
    userAgent: null,
  });
  expect(await resolveSession(ce, 'staff', token)).toMatchObject({ staffUserId: oldStaffId });
  const update = {
    action: 'updateStaff',
    id: oldStaffId,
    roles: ['CARE_COORDINATOR'],
    active: false,
  } as const;
  await expect(management.execute(ce, { ...update, roles: [...update.roles] })).rejects.toThrow(
    /take over open work/,
  );
  expect(await resolveSession(ce, 'staff', token)).toMatchObject({ staffUserId: oldStaffId });

  await management.execute(ce, { ...update, roles: [...update.roles], transferTo: replacement.id });
  expect(await resolveSession(ce, 'staff', token)).toBeNull();
  expect((await h.deps.repos.staffSessions.findByTokenHash(tokenHash))?.revokedAt).toEqual(h.now);
  await expect(operations.getEpisode(outgoing, episodeId)).rejects.toThrow(/quote.view/);
  const incoming = contextFor(h.deps, staffPrincipal(replacement.id, ['CARE_COORDINATOR']));
  expect(await operations.getEpisode(incoming, episodeId)).toMatchObject({ canManage: true });
  expect(await operations.listLeads(incoming)).toContainEqual(
    expect.objectContaining({ episodeId }),
  );
}, 60_000);
