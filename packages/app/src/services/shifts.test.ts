import { describe, expect, it } from 'vitest';
import { CLINICAL_KEYWORDS, clinicalKeywordsInIdentifier } from '@carebridge/domain';
import * as channel from './channel.ts';
import * as shifts from './shifts.ts';
import { FAR_A, HOUR, MIN, SITE_A, createHarness, type Harness } from '../test/harness.ts';
import { assignedShift, iso } from '../test/flows.ts';

function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.length ? keyPaths(value[0], `${prefix}[]`) : [];
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return [path, ...keyPaths(v, path)];
  });
}

describe('BR-1 and BR-6: creating and assigning shifts', () => {
  it('BR-6: shifts are 8 to 16 hours', async () => {
    const h = await createHarness();
    const cc = h.staff('CARE_COORDINATOR');
    const base = {
      episodeId: (await h.episodes())[0]!.id,
      roleTier: 'RN' as const,
      replacementRequired: false,
    };
    const at = (hours: number) => iso(new Date(h.now.getTime() + hours * HOUR));
    await expect(
      shifts.createShift(cc, { ...base, startsAt: at(1), endsAt: at(8.9) }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    await expect(
      shifts.createShift(cc, { ...base, startsAt: at(1), endsAt: at(17.5) }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    await expect(
      shifts.createShift(cc, { ...base, startsAt: at(1), endsAt: at(9) }),
    ).resolves.toBeTruthy();
    await expect(
      shifts.createShift(cc, { ...base, startsAt: at(1), endsAt: at(17) }),
    ).resolves.toBeTruthy();
  });

  it('only the episodeâ€™s Care Coordinator creates and assigns shifts', async () => {
    const h = await createHarness();
    const input = {
      episodeId: (await h.episodes())[0]!.id,
      roleTier: 'RN' as const,
      startsAt: iso(new Date(h.now.getTime() + HOUR)),
      endsAt: iso(new Date(h.now.getTime() + 13 * HOUR)),
      replacementRequired: false,
    };
    for (const role of ['CLINICAL_EXEC', 'OPS_EXEC', 'MEDICAL_ASSISTANT', 'AUDITOR'] as const) {
      await expect(shifts.createShift(h.staff(role), input)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    }
  });

  it('BR-1: Bench Hold and Inactive nurses are never assignable', async () => {
    const h = await createHarness();
    const cc = h.staff('CARE_COORDINATOR');
    for (const name of ['Harry', 'Ivy', 'Alice', 'Connie']) {
      const n = (await h.nurseByName(name))!;
      const shift = await shifts.createShift(cc, {
        episodeId: (await h.episodes())[0]!.id,
        roleTier: n.roleTier,
        startsAt: iso(new Date(h.now.getTime() + HOUR)),
        endsAt: iso(new Date(h.now.getTime() + 13 * HOUR)),
        replacementRequired: false,
      });
      await expect(
        shifts.assignShift(cc, shift.id, { nurseId: n.id, acknowledgeFatigueWarning: false }),
      ).rejects.toMatchObject({ code: 'BLOCKED', message: expect.stringMatching(/BR-1/) });
    }
  });

  it('BR-13: three consecutive 16 h days is a soft warning staff can acknowledge', async () => {
    const h = await createHarness();
    const cc = h.staff('CARE_COORDINATOR');
    const bella = (await h.nurseByName('Bella'))!;
    const ids: string[] = [];
    for (let d = 0; d < 3; d++) {
      const s = await shifts.createShift(cc, {
        episodeId: (await h.episodes())[0]!.id,
        roleTier: 'RN',
        startsAt: iso(new Date(h.now.getTime() + (24 * d + 1) * HOUR)),
        endsAt: iso(new Date(h.now.getTime() + (24 * d + 17) * HOUR)),
        replacementRequired: false,
      });
      ids.push(s.id);
    }
    await shifts.assignShift(cc, ids[0]!, { nurseId: bella.id, acknowledgeFatigueWarning: false });
    await shifts.assignShift(cc, ids[1]!, { nurseId: bella.id, acknowledgeFatigueWarning: false });
    await expect(
      shifts.assignShift(cc, ids[2]!, { nurseId: bella.id, acknowledgeFatigueWarning: false }),
    ).rejects.toMatchObject({ code: 'FATIGUE_WARNING' });
    const ok = await h.audited(() =>
      shifts.assignShift(cc, ids[2]!, { nurseId: bella.id, acknowledgeFatigueWarning: true }),
    );
    expect(ok.fatigueWarnings[0]?.kind).toBe('CONSECUTIVE_LONG_DAYS');
  });
});

describe('Role tier: exact match, or a Care Coordinator override to a HIGHER tier (owner decision 2026-11-28)', () => {
  async function shiftFor(h: Harness, roleTier: 'RN' | 'LPN' | 'CNA') {
    return shifts.createShift(h.staff('CARE_COORDINATOR'), {
      episodeId: (await h.episodes())[0]!.id,
      roleTier,
      startsAt: iso(new Date(h.now.getTime() + HOUR)),
      endsAt: iso(new Date(h.now.getTime() + 13 * HOUR)),
      replacementRequired: false,
    });
  }
  const assign = async (h: Harness, shiftId: string, name: string, reason?: string) =>
    shifts.assignShift(h.staff('CARE_COORDINATOR'), shiftId, {
      nurseId: (await h.nurseByName(name))!.id,
      acknowledgeFatigueWarning: false,
      ...(reason === undefined ? {} : { tierOverrideReason: reason }),
    });

  it('an exact tier match is assigned with no override recorded', async () => {
    const h = await createHarness();
    const shift = await shiftFor(h, 'LPN');
    await h.audited(() => assign(h, shift.id, 'Ben'));
    const a = (await h.tables.assignments.all()).find((x) => x.shiftId === shift.id)!;
    expect(a.tierOverrideReason).toBeNull();
  });

  it('a higher tier without a reason is refused', async () => {
    const h = await createHarness();
    const shift = await shiftFor(h, 'LPN');
    await expect(assign(h, shift.id, 'Bella')).rejects.toMatchObject({
      code: 'BLOCKED',
      details: { code: 'TIER_MISMATCH' },
    });
    await expect(assign(h, shift.id, 'Bella', '   ')).rejects.toMatchObject({
      code: 'BLOCKED',
      details: { code: 'OVERRIDE_REASON_REQUIRED' },
    });
    expect((await h.tables.assignments.all()).filter((x) => x.shiftId === shift.id)).toEqual([]);
  });

  it('a higher tier with a reason is assigned, the reason stored and audited', async () => {
    const h = await createHarness();
    const shift = await shiftFor(h, 'CNA');
    await h.audited(() => assign(h, shift.id, 'Bella', 'No CNA free; family agreed'));
    const a = (await h.tables.assignments.all()).find((x) => x.shiftId === shift.id)!;
    expect(a.tierOverrideReason).toBe('No CNA free; family agreed');
    const entry = (await h.tables.audit.all()).find(
      (e) => e.action === 'shift.assigned' && e.entityId === a.id,
    );
    expect(entry?.after).toMatchObject({
      tierOverride: { shiftTier: 'CNA', nurseTier: 'RN', reason: 'No CNA free; family agreed' },
    });
  });

  it('a LOWER tier is never assigned, even with a reason', async () => {
    const h = await createHarness();
    const rn = await shiftFor(h, 'RN');
    for (const name of ['Ben', 'Bianca']) {
      await expect(assign(h, rn.id, name, 'urgent cover')).rejects.toMatchObject({
        code: 'BLOCKED',
        details: { code: 'LOWER_TIER' },
      });
    }
    const lpn = await shiftFor(h, 'LPN');
    await expect(assign(h, lpn.id, 'Bianca', 'urgent cover')).rejects.toMatchObject({
      details: { code: 'LOWER_TIER' },
    });
  });
});

describe('Acceptance 2 (N-3.1 to N-3.3): the nurse sees the shift with address and instructions, never clinical fields', () => {
  it('detail has the operational patient view only, and the address view is audited', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella', { startInMs: 2 * HOUR });
    const list = await shifts.listMyShifts(await h.nurse('Bella'), 'upcoming');
    expect(list.map((s) => s.id)).toEqual([shift.id]);

    const detail = await shifts.getMyShift(await h.nurse('Bella'), shift.id);
    expect(detail.operationalDetails).toBe(true);
    expect(detail.shift).toMatchObject({
      patient: { label: 'Margaret' },
      serviceAddress: { line1: '100 Example Street', city: 'Sampletown' },
      operationalInstructions: expect.stringMatching(/side entrance/),
    });
    const paths = keyPaths(detail);
    expect(paths.flatMap((p) => clinicalKeywordsInIdentifier(p, CLINICAL_KEYWORDS))).toEqual([]);
    expect(JSON.stringify(detail)).not.toMatch(/lastName|"Sample"|legalHold|maskedName/);
    expect((await h.tables.audit.all()).some((a) => a.action === 'shift.address.viewed')).toBe(
      true,
    );
  });

  it('Acceptance 8: another nurse cannot read the shift (not found, nothing to enumerate)', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella', { startInMs: 2 * HOUR });
    await expect(shifts.getMyShift(await h.nurse('Ben'), shift.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await shifts.listMyShifts(await h.nurse('Ben'))).toEqual([]);
    await expect(shifts.clockIn(await h.nurse('Ben'), shift.id, SITE_A)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});

describe('Acceptance 3 (N-4.1, N-4.5, BR-7): geofenced clock-in and exceptions', () => {
  it('clock-in fails outside the geofence; the exception creates a Task; approval records the event', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella', { startInMs: 5 * MIN });
    const me = await h.nurse('Bella');
    const refused = await h.audited(() => shifts.clockIn(me, shift.id, FAR_A));
    expect(refused).toMatchObject({
      ok: false,
      blocks: ['OUTSIDE_GEOFENCE'],
      canRequestException: true,
    });

    const geo = await h.audited(() =>
      shifts.requestGeoException(me, shift.id, {
        kind: 'IN',
        position: FAR_A,
        reason: 'GPS shows the next block',
      }),
    );
    const task = (await h.tables.tasks.all()).find((t) => t.geoExceptionId === geo.id);
    expect(task).toMatchObject({
      type: 'GEO_EXCEPTION',
      status: 'OPEN',
      ownerId: h.staffId('CARE_COORDINATOR'),
    });
    expect((await shifts.getMyShift(me, shift.id)).clock.pendingGeoException?.id).toBe(geo.id);

    // Only the episode's coordinator reviews it.
    await expect(
      shifts.reviewGeoException(h.staff('OPS_EXEC'), geo.id, 'APPROVED'),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await h.audited(() =>
      shifts.reviewGeoException(h.staff('CARE_COORDINATOR'), geo.id, 'APPROVED'),
    );
    const events = (await h.tables.clockEvents.all()).filter(
      (e) => e.shiftId === shift.id && e.accepted,
    );
    expect(events).toEqual([expect.objectContaining({ kind: 'IN', geoExceptionId: geo.id })]);
    expect((await h.tables.tasks.get(task!.id))?.status).toBe('DONE');
    expect((await h.tables.shifts.get(shift.id))?.status).toBe('IN_PROGRESS');
  });

  it('inside the geofence and within 15 minutes of the start, clock-in works; earlier it does not', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella', { startInMs: 40 * MIN });
    const early = await shifts.clockIn(await h.nurse('Bella'), shift.id, SITE_A);
    expect(early).toMatchObject({ ok: false, blocks: ['TOO_EARLY'], canRequestException: false });
    await expect(
      shifts.requestGeoException(await h.nurse('Bella'), shift.id, {
        kind: 'IN',
        position: FAR_A,
        reason: 'x',
      }),
    ).rejects.toMatchObject({ code: 'BLOCKED' });
    h.advance(26 * MIN);
    expect(await shifts.clockIn(await h.nurse('Bella'), shift.id, SITE_A)).toMatchObject({
      ok: true,
    });
  });
});

describe('Acceptance 4 (N-4.2 to N-4.4, BR-8): clock-out', () => {
  it('is blocked until the checklist is done', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella');
    const me = await h.nurse('Bella');
    await shifts.clockIn(me, shift.id, SITE_A);
    h.advance(12 * HOUR);
    const blocked = await shifts.clockOut(me, shift.id, SITE_A);
    expect(blocked).toMatchObject({ ok: false, blocks: ['CHECKLIST_INCOMPLETE'] });
    // The handover item does not apply to a shift that is not replacement-required.
    expect(blocked.ok === false && blocked.missingItems).toEqual(['arrival-check', 'home-safety']);
    await h.audited(() => shifts.tickChecklistItem(me, shift.id, 'arrival-check'));
    await shifts.tickChecklistItem(me, shift.id, 'home-safety');
    await expect(shifts.tickChecklistItem(me, shift.id, 'handover')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await h.audited(() => shifts.clockOut(me, shift.id, SITE_A))).toMatchObject({
      ok: true,
    });
    expect((await h.tables.shifts.get(shift.id))?.status).toBe('COMPLETED');
  });

  it('for a replacement-required shift, waits for the relief nurse and the handover item', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella', { replacementRequired: true });
    const relief = await assignedShift(h, 'Ben', { startInMs: 12 * HOUR });
    const bella = await h.nurse('Bella');
    await shifts.clockIn(bella, shift.id, SITE_A);
    for (const item of ['arrival-check', 'home-safety'])
      await shifts.tickChecklistItem(bella, shift.id, item);
    h.advance(12 * HOUR - 10 * MIN);
    expect(await shifts.clockOut(bella, shift.id, SITE_A)).toMatchObject({
      ok: false,
      blocks: ['RELIEF_NOT_CLOCKED_IN', 'HANDOVER_NOT_TICKED'],
    });
    expect(await shifts.clockIn(await h.nurse('Ben'), relief.id, SITE_A)).toMatchObject({
      ok: true,
    });
    expect((await shifts.getMyShift(bella, shift.id)).clock.relief).toEqual({ clockedIn: true });
    expect(await shifts.clockOut(bella, shift.id, SITE_A)).toMatchObject({
      ok: false,
      blocks: ['HANDOVER_NOT_TICKED'],
    });
    await shifts.tickChecklistItem(bella, shift.id, 'handover');
    expect(await shifts.clockOut(bella, shift.id, SITE_A)).toMatchObject({ ok: true });
  });

  it('clock-out outside the geofence offers an exception; approval completes the shift', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella');
    const me = await h.nurse('Bella');
    await shifts.clockIn(me, shift.id, SITE_A);
    for (const item of ['arrival-check', 'home-safety'])
      await shifts.tickChecklistItem(me, shift.id, item);
    h.advance(12 * HOUR);
    expect(await shifts.clockOut(me, shift.id, FAR_A)).toMatchObject({
      ok: false,
      blocks: ['OUTSIDE_GEOFENCE'],
      canRequestException: true,
    });
    const geo = await shifts.requestGeoException(me, shift.id, {
      kind: 'OUT',
      position: FAR_A,
      reason: 'drift',
    });
    await shifts.reviewGeoException(h.staff('CARE_COORDINATOR'), geo.id, 'APPROVED');
    expect((await h.tables.shifts.get(shift.id))?.status).toBe('COMPLETED');
  });
});

describe('BR-15 / N-3.4 / N-3.5: episode channel', () => {
  it('readable only while assigned; clinical keywords give a logged soft warning', async () => {
    const h = await createHarness();
    const shift = await assignedShift(h, 'Bella');
    const episodeId = shift.episodeId;
    const me = await h.nurse('Bella');
    await expect(channel.getMyChannel(await h.nurse('Ben'), episodeId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await channel.listMyChannels(me)).toEqual([{ episodeId, patientLabel: 'Margaret' }]);

    await h.audited(() =>
      channel.postToMyChannel(me, episodeId, {
        body: 'Side door code is 4411',
        acknowledgeWarning: false,
      }),
    );
    await expect(
      channel.postToMyChannel(me, episodeId, {
        body: 'Gave her meds at 9',
        acknowledgeWarning: false,
      }),
    ).rejects.toMatchObject({ code: 'CLINICAL_KEYWORD_WARNING', details: { terms: ['meds'] } });
    expect(
      (await h.tables.audit.all()).some((a) => a.action === 'channel.clinicalWarning.shown'),
    ).toBe(true);
    const posted = await channel.postToMyChannel(me, episodeId, {
      body: 'Gave her meds at 9',
      acknowledgeWarning: true,
    });
    expect(posted.clinicalWarning).toBe(true);
    const view = await channel.getMyChannel(me, episodeId);
    expect(view.messages.map((m) => m.author?.name)).toEqual(['Bella', 'Bella']);

    // Access ends when the assignment ends.
    await shifts.clockIn(me, shift.id, SITE_A);
    for (const item of ['arrival-check', 'home-safety'])
      await shifts.tickChecklistItem(me, shift.id, item);
    h.advance(12 * HOUR);
    await shifts.clockOut(me, shift.id, SITE_A);
    await expect(channel.getMyChannel(me, episodeId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('staff: only the coordinator of the episode (and executives) post', async () => {
    const h = await createHarness();
    const episodeId = (await h.episodes())[0]!.id;
    await h.audited(() =>
      channel.postToStaffChannel(h.staff('CARE_COORDINATOR'), episodeId, {
        body: 'Family away on Friday',
        acknowledgeWarning: false,
      }),
    );
    await expect(
      channel.postToStaffChannel(h.staff('AUDITOR'), episodeId, {
        body: 'x',
        acknowledgeWarning: false,
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});
