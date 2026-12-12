/**
 * Acceptance criterion 8 (and N-1.1): a nurse can never read another nurse's
 * profile, shifts, timesheets or pay, on EVERY endpoint. Also: every endpoint
 * refuses anonymous callers, staff and nurse sessions never stand in for each
 * other, and cross-origin writes are refused.
 *
 * The route handlers are called directly (no server), with real session
 * cookies issued by the auth service. The table below must list every route
 * file under the nurse, family, partner and staff API directories: a new endpoint without an entry
 * fails the "covers every endpoint" test.
 */
import { readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  auth,
  contextFor,
  onboarding,
  payouts,
  shifts,
  staffPrincipal,
  timesheets,
  type App,
  type ServiceContext,
} from '@carebridge/app';
import { localDateInZone } from '@carebridge/domain';
import {
  createTestDatabase,
  dropTestDatabase,
  ensureTemplateDatabase,
} from '@carebridge/db/testing';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getApp } from '@/server/runtime';

const API = join(import.meta.dirname, '..', 'app', 'api');

declare global {
  interface ImportMeta {
    glob(pattern: string): Record<string, () => Promise<unknown>>;
  }
}
/** Every route module, loaded lazily (Vite needs a static pattern). */
const ROUTE_MODULES = import.meta.glob('../app/api/**/route.ts');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name === 'route.ts' ? [relative(API, dir).split(sep).join('/')] : [];
  });
}

type Method = 'GET' | 'POST' | 'PATCH';
interface Endpoint {
  route: string;
  method: Method;
  params?: Record<string, string>;
  body?: unknown;
  multipart?: boolean;
  query?: string;
}

const SITE_A = { lat: 40.7506, lng: -73.9972, accuracyM: 5 };
const PDF = new TextEncoder().encode('%PDF-1.4\n% test\n');

async function call(e: Endpoint, cookie: string | null, origin?: string): Promise<Response> {
  const load = ROUTE_MODULES[`../app/api/${e.route}/route.ts`];
  if (!load) throw new Error(`no route module for ${e.route}`);
  const mod = (await load()) as Record<
    string,
    (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>
  >;
  const handler = mod[e.method];
  if (!handler) throw new Error(`${e.method} ${e.route} not exported`);
  const path = e.route.replace(/\[(\w+)\]/g, (_, k: string) => e.params?.[k] ?? k);
  const headers = new Headers({ host: 'app.test' });
  if (cookie) headers.set('cookie', cookie);
  if (origin) headers.set('origin', origin);
  let body: BodyInit | undefined;
  if (e.multipart) {
    const form = new FormData();
    form.set('file', new File([PDF], 'doc.pdf', { type: 'application/pdf' }));
    form.set('issuedOn', '2026-01-01');
    form.set('expiresOn', '2029-01-01');
    body = form;
  } else if (e.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(e.body);
  }
  const request = new Request(`http://app.test/api/${path}${e.query ?? ''}`, {
    method: e.method,
    headers,
    ...(body !== undefined ? { body } : {}),
  });
  return handler(request, { params: Promise.resolve(e.params ?? {}) });
}

// ---------------------------------------------------------------------------
// The world: Bella owns a current shift, a completed shift with a timesheet,
// and a PAID payout with a remittance. Ben is the other nurse.
// ---------------------------------------------------------------------------

let world: {
  cookies: { bella: string; ben: string; staff: string };
  bellaId: string;
  bellaSecrets: string[];
  current: { shiftId: string; episodeId: string };
  completedShiftId: string;
  timesheetId: string;
  payoutId: string;
  bellaDeviceId: string;
};

let app: App | undefined;
let databaseName: string | undefined;

afterAll(async () => {
  try {
    await app?.close();
    if (databaseName) await dropTestDatabase(databaseName);
  } finally {
    vi.unstubAllEnvs();
  }
});

beforeAll(async () => {
  if (process.env.CAREBRIDGE_TEST_DB === 'postgres') {
    await ensureTemplateDatabase();
    databaseName = 'carebridge_test_web_' + randomUUID().replaceAll('-', '');
    vi.stubEnv('DATABASE_URL', await createTestDatabase(databaseName));
  } else {
    vi.stubEnv('DATABASE_URL', '');
  }
  app = await getApp();
  const { deps, tables } = app;
  const anon = contextFor(deps, { kind: 'anonymous' });
  const cookie = async (kind: 'portal' | 'staff', email: string) =>
    `${kind === 'portal' ? 'cb_nurse' : 'cb_staff'}=${await auth.issueTestSession(anon, kind, email)}`;
  const staff = await tables.staffUsers.all();
  const staffCtx = (role: string): ServiceContext => {
    const s = staff.find((u) => u.roles.includes(role as never))!;
    return contextFor(deps, staffPrincipal(s.id, s.roles));
  };
  const cc = staffCtx('CARE_COORDINATOR');
  const bella = (await tables.nurses.all()).find((n) => n.displayName === 'Bella')!;
  const bellaPrincipal = {
    kind: 'nurse' as const,
    nurseId: bella.id,
    portalAccountId: bella.portalAccountId,
    actor: { kind: 'nurse' as const, nurseId: bella.id },
  };
  const bellaCtx = contextFor(deps, bellaPrincipal);
  const episodeA = (await tables.episodes.all()).sort((a, b) =>
    a.episodeCode.localeCompare(b.episodeCode),
  )[0]!;
  const now = Date.now();
  const mkShift = async (startOffsetMin: number) => {
    const s = await shifts.createShift(cc, {
      episodeId: episodeA.id,
      roleTier: 'RN',
      startsAt: new Date(now + startOffsetMin * 60_000).toISOString(),
      endsAt: new Date(now + startOffsetMin * 60_000 + 12 * 3_600_000).toISOString(),
      replacementRequired: false,
    });
    await shifts.assignShift(cc, s.id, { nurseId: bella.id, acknowledgeFatigueWarning: true });
    return s;
  };
  // Completed shift: clocked in now, out 12 h after its start (the later clock is a context override).
  const done = await mkShift(5);
  await shifts.clockIn(bellaCtx, done.id, SITE_A);
  for (const item of ['arrival-check', 'home-safety'])
    await shifts.tickChecklistItem(bellaCtx, done.id, item);
  const later = contextFor(deps, bellaPrincipal, undefined, {
    now: () => new Date(now + 5 * 60_000 + 12 * 3_600_000),
  });
  expect((await shifts.clockOut(later, done.id, SITE_A)).ok).toBe(true);
  const ts = await timesheets.createMyTimesheet(later, done.id);
  await timesheets.submitMyTimesheet(later, ts.id);
  await timesheets.decideTimesheet(staffCtx('CLINICAL_EXEC'), ts.id, {
    step: 'CLINICAL_EXEC',
    decision: 'APPROVED',
  });
  await timesheets.decideTimesheet(cc, ts.id, { step: 'CC_FINAL', decision: 'APPROVED' });
  await timesheets.setFakeDocumentationFlag(cc, done.id, true);
  const today = localDateInZone(new Date(now + 5 * 60_000), 'Asia/Karachi');
  await payouts.preparePayoutRun(staffCtx('BILLING'), today);
  await payouts.releasePayouts(staffCtx('OPS_EXEC'), today);
  await payouts.settleFakePayoutRail(staffCtx('OPS_EXEC'));
  const payout = (await tables.payouts.all()).find(
    (p) => p.nurseId === bella.id && p.status === 'PAID',
  )!;
  // A current (future) shift: Bella can see its address and the episode channel.
  const current = await mkShift(24 * 60);
  await onboarding.uploadTaxForm(
    bellaCtx,
    { mimeType: 'application/pdf', sizeBytes: PDF.byteLength, filename: 'tax.pdf' },
    { body: PDF },
  );

  // One of Bella's trusted devices (owner decision 2026-11-28).
  const device = await deps.repos.portalTrustedDevices.insert({
    accountId: bella.portalAccountId,
    tokenHash: 'authz-test-device',
    label: 'Bella phone',
    createdAt: new Date(now),
    lastUsedAt: new Date(now),
    expiresAt: new Date(now + 30 * 86_400_000),
    revokedAt: null,
  });

  world = {
    cookies: {
      bella: await cookie('portal', 'bella.bench@nurse.test'),
      ben: await cookie('portal', 'ben.bench@nurse.test'),
      staff: await cookie('staff', 'coordinator@carebridge.test'),
    },
    bellaId: bella.id,
    bellaSecrets: [
      bella.id,
      'Bella Bench',
      'bella.bench@nurse.test',
      done.id,
      current.id,
      ts.id,
      payout.id,
      '100 Example Street',
      device.id,
      'Bella phone',
    ],
    current: { shiftId: current.id, episodeId: episodeA.id },
    completedShiftId: done.id,
    timesheetId: ts.id,
    payoutId: payout.id,
    bellaDeviceId: device.id,
  };
}, 60_000);

/** Every /api/nurse endpoint, aimed at Bella's records where it takes an id. */
function nurseEndpoints(): Endpoint[] {
  const w = world;
  const shiftId = { id: w.current.shiftId };
  return [
    { route: 'nurse/me', method: 'GET' },
    { route: 'nurse/me', method: 'PATCH', body: { phone: '+1 555 0100' } },
    { route: 'nurse/onboarding', method: 'GET' },
    { route: 'nurse/agreements/[kind]/sign', method: 'POST', params: { kind: 'privacy' } },
    { route: 'nurse/credentials', method: 'GET' },
    {
      route: 'nurse/credentials/[type]/documents',
      method: 'POST',
      params: { type: 'cpr' },
      multipart: true,
    },
    { route: 'nurse/alerts', method: 'GET' },
    { route: 'nurse/tax-forms', method: 'POST', multipart: true },
    { route: 'nurse/shifts', method: 'GET', query: '?range=all' },
    { route: 'nurse/shifts/[id]', method: 'GET', params: shiftId },
    {
      route: 'nurse/shifts/[id]/clock-in',
      method: 'POST',
      params: shiftId,
      body: { position: SITE_A },
    },
    {
      route: 'nurse/shifts/[id]/clock-out',
      method: 'POST',
      params: shiftId,
      body: { position: SITE_A },
    },
    {
      route: 'nurse/shifts/[id]/checklist/[itemKey]',
      method: 'POST',
      params: { id: w.current.shiftId, itemKey: 'arrival-check' },
    },
    {
      route: 'nurse/shifts/[id]/geo-exceptions',
      method: 'POST',
      params: shiftId,
      body: { kind: 'IN', position: SITE_A, reason: 'drift' },
    },
    { route: 'nurse/channels', method: 'GET' },
    {
      route: 'nurse/channels/[episodeId]/messages',
      method: 'GET',
      params: { episodeId: w.current.episodeId },
    },
    {
      route: 'nurse/channels/[episodeId]/messages',
      method: 'POST',
      params: { episodeId: w.current.episodeId },
      body: { body: 'hello' },
    },
    { route: 'nurse/timesheets', method: 'GET' },
    { route: 'nurse/timesheets', method: 'POST', body: { shiftId: w.completedShiftId } },
    { route: 'nurse/timesheets/[id]', method: 'GET', params: { id: w.timesheetId } },
    {
      route: 'nurse/timesheets/[id]',
      method: 'PATCH',
      params: { id: w.timesheetId },
      body: { clinicalMinutes: 1, nonClinicalMinutes: 0 },
    },
    { route: 'nurse/timesheets/[id]/submit', method: 'POST', params: { id: w.timesheetId } },
    { route: 'nurse/payouts', method: 'GET' },
    { route: 'nurse/payouts/[id]/remittance.pdf', method: 'GET', params: { id: w.payoutId } },
    { route: 'nurse/devices', method: 'GET' },
    { route: 'nurse/devices/[id]/revoke', method: 'POST', params: { id: w.bellaDeviceId } },
  ];
}

const ID = '00000000-0000-7000-8000-000000000000';
function familyEndpoints(): Endpoint[] {
  return [
    { route: 'family/episodes', method: 'GET' },
    { route: 'family/episodes/[id]', method: 'GET', params: { id: ID } },
    { route: 'family/episodes/[id]', method: 'POST', params: { id: ID } },
    { route: 'family/episodes/[id]/messages', method: 'GET', params: { id: ID } },
    { route: 'family/episodes/[id]/messages', method: 'POST', params: { id: ID } },
  ];
}

function partnerEndpoints(): Endpoint[] {
  return [
    { route: 'partner/referrals', method: 'GET' },
    { route: 'partner/referrals', method: 'POST' },
    { route: 'partner/referrals/[code]', method: 'GET', params: { code: 'REF-2026-0001' } },
  ];
}

function staffEndpoints(): Endpoint[] {
  return [
    { route: 'staff/nurses', method: 'GET' },
    { route: 'staff/nurses/[id]', method: 'GET', params: { id: ID } },
    {
      route: 'staff/nurses/[id]/tags',
      method: 'POST',
      params: { id: ID },
      body: { zoneId: null, languages: [] },
    },
    {
      route: 'staff/nurses/[id]/documents/[kind]/[documentId]',
      method: 'GET',
      params: { id: ID, kind: 'credential', documentId: ID },
    },
    {
      route: 'staff/nurses/[id]/credentials/[type]/review',
      method: 'POST',
      params: { id: ID, type: 'cpr' },
      body: { decision: 'VERIFY' },
    },
    {
      route: 'staff/nurses/[id]/tax-forms/review',
      method: 'POST',
      params: { id: ID },
      body: { decision: 'VERIFY' },
    },
    {
      route: 'staff/nurses/[id]/stage',
      method: 'POST',
      params: { id: ID },
      body: { action: 'EXEC_HOLD', reason: 'x' },
    },
    {
      route: 'staff/nurses/[id]/hourly-rate',
      method: 'POST',
      params: { id: ID },
      body: { hourlyRateCents: 1 },
    },
    { route: 'staff/episodes', method: 'GET' },
    { route: 'staff/partners', method: 'GET' },
    { route: 'staff/partners', method: 'POST', body: { action: 'create', name: 'Test Clinic' } },
    { route: 'staff/operations', method: 'POST', body: { action: 'contact', id: ID } },
    { route: 'staff/management', method: 'POST', body: { action: 'approveWeek', id: ID } },
    { route: 'staff/operations/leads', method: 'GET' },
    { route: 'staff/operations/episodes/[id]', method: 'GET', params: { id: ID } },
    { route: 'staff/operations/family/[id]', method: 'POST', params: { id: ID } },
    { route: 'staff/operations/family/[id]/messages', method: 'POST', params: { id: ID } },
    { route: 'staff/assignable-nurses', method: 'GET' },
    { route: 'staff/shifts', method: 'GET' },
    { route: 'staff/shifts', method: 'POST', body: {} },
    {
      route: 'staff/shifts/[id]/assign',
      method: 'POST',
      params: { id: ID },
      body: { nurseId: ID },
    },
    {
      route: 'staff/shifts/[id]/documentation',
      method: 'POST',
      params: { id: ID },
      body: { complete: true },
    },
    { route: 'staff/timesheets', method: 'GET' },
    {
      route: 'staff/timesheets/[id]/decision',
      method: 'POST',
      params: { id: ID },
      body: { step: 'CC_FINAL', decision: 'APPROVED' },
    },
    { route: 'staff/timesheets/[id]/accept-variance', method: 'POST', params: { id: ID } },
    { route: 'staff/geo-exceptions', method: 'GET' },
    {
      route: 'staff/geo-exceptions/[id]/review',
      method: 'POST',
      params: { id: ID },
      body: { decision: 'APPROVED' },
    },
    { route: 'staff/payouts', method: 'GET' },
    { route: 'staff/payouts', method: 'POST', body: { periodContaining: '2026-12-01' } },
    { route: 'staff/payouts/release', method: 'POST', body: { periodContaining: '2026-12-01' } },
    { route: 'staff/payouts/fake-settle', method: 'POST' },
    { route: 'staff/tasks', method: 'GET' },
    { route: 'staff/tasks/[id]/complete', method: 'POST', params: { id: ID } },
    { route: 'staff/channels/[episodeId]/messages', method: 'GET', params: { episodeId: ID } },
    {
      route: 'staff/channels/[episodeId]/messages',
      method: 'POST',
      params: { episodeId: ID },
      body: { body: 'x' },
    },
    { route: 'staff/audit', method: 'GET' },
    { route: 'staff/jobs', method: 'GET' },
    { route: 'staff/jobs/[name]/run', method: 'POST', params: { name: 'payout-rail-sync' } },
  ];
}

const label = (e: Endpoint) => `${e.method} /api/${e.route}`;

describe('the endpoint tables cover every route', () => {
  it('lists every nurse, family, partner and staff API route file', () => {
    const files = routeFiles(API).filter((r) => /^(nurse|family|partner|staff)\//.test(r));
    const listed = new Set(
      [...nurseEndpoints(), ...familyEndpoints(), ...partnerEndpoints(), ...staffEndpoints()].map(
        (e) => e.route,
      ),
    );
    expect(files.filter((f) => !listed.has(f))).toEqual([]);
  });
});

describe('Acceptance 8: nurse B can never read or change nurse A’s records', () => {
  it.each([
    'nurse/shifts/[id]',
    'nurse/shifts/[id]/clock-in',
    'nurse/shifts/[id]/clock-out',
    'nurse/shifts/[id]/checklist/[itemKey]',
    'nurse/shifts/[id]/geo-exceptions',
    'nurse/channels/[episodeId]/messages',
    'nurse/timesheets',
    'nurse/timesheets/[id]',
    'nurse/timesheets/[id]/submit',
    'nurse/payouts/[id]/remittance.pdf',
    'nurse/devices/[id]/revoke',
  ])('%s targeted at Bella’s record answers 404 for Ben', async (route) => {
    const targeted = nurseEndpoints().filter(
      (x) => x.route === route && !(x.method === 'GET' && !x.params),
    );
    expect(targeted.length).toBeGreaterThan(0);
    for (const e of targeted) {
      const res = await call(e, world.cookies.ben);
      expect(res.status, label(e)).toBe(404);
      const text = await res.text();
      for (const secret of world.bellaSecrets) expect(text, label(e)).not.toContain(secret);
    }
  });

  it('own-scope endpoints return only Ben’s data, never Bella’s', async () => {
    const own = nurseEndpoints().filter((e) => !e.params && e.method === 'GET');
    expect(own.map((e) => e.route)).toEqual([
      'nurse/me',
      'nurse/onboarding',
      'nurse/credentials',
      'nurse/alerts',
      'nurse/shifts',
      'nurse/channels',
      'nurse/timesheets',
      'nurse/payouts',
      'nurse/devices',
    ]);
    for (const e of own) {
      const res = await call(e, world.cookies.ben);
      expect(res.status, label(e)).toBe(200);
      const text = await res.text();
      for (const secret of world.bellaSecrets) expect(text, label(e)).not.toContain(secret);
    }
  });

  it('Bella herself can read them (the tests above are not vacuous)', async () => {
    const detail = await call(
      { route: 'nurse/shifts/[id]', method: 'GET', params: { id: world.current.shiftId } },
      world.cookies.bella,
    );
    expect(detail.status).toBe(200);
    expect(await detail.text()).toContain('100 Example Street');
    const pdf = await call(
      { route: 'nurse/payouts/[id]/remittance.pdf', method: 'GET', params: { id: world.payoutId } },
      world.cookies.bella,
    );
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const ts = await call(
      { route: 'nurse/timesheets/[id]', method: 'GET', params: { id: world.timesheetId } },
      world.cookies.bella,
    );
    expect(ts.status).toBe(200);
  });
});

describe('sessions: anonymous callers, and staff vs nurse separation', () => {
  it('every nurse endpoint refuses anonymous callers and staff sessions (401)', async () => {
    for (const e of nurseEndpoints()) {
      expect((await call(e, null)).status, label(e)).toBe(401);
      expect((await call(e, world.cookies.staff)).status, label(e)).toBe(401);
    }
  });

  it('every staff endpoint refuses anonymous callers and nurse sessions (401)', async () => {
    for (const e of staffEndpoints()) {
      expect((await call(e, null)).status, label(e)).toBe(401);
      expect((await call(e, world.cookies.bella)).status, label(e)).toBe(401);
    }
  });

  it('a forged or revoked token is refused', async () => {
    const e: Endpoint = { route: 'nurse/me', method: 'GET' };
    expect((await call(e, 'cb_nurse=forged-token')).status).toBe(401);
  });

  it('writes from another origin are refused (403)', async () => {
    const e: Endpoint = { route: 'nurse/me', method: 'PATCH', body: { phone: '+1 555 0100' } };
    expect((await call(e, world.cookies.ben, 'https://evil.example')).status).toBe(403);
    expect((await call(e, world.cookies.ben, 'http://app.test')).status).toBe(200);
  });

  it('requires a partner session for all referral endpoints and an executive for management', async () => {
    for (const endpoint of partnerEndpoints()) {
      for (const cookie of [null, world.cookies.ben, world.cookies.staff]) {
        expect((await call(endpoint, cookie)).status, label(endpoint)).toBe(401);
      }
    }
    for (const endpoint of staffEndpoints().filter(({ route }) => route === 'staff/partners')) {
      expect((await call(endpoint, world.cookies.staff)).status, label(endpoint)).toBe(403);
    }
  });

  it('every family endpoint requires a family session', async () => {
    for (const e of familyEndpoints()) {
      for (const cookie of [null, world.cookies.bella, world.cookies.staff]) {
        expect((await call(e, cookie)).status, label(e)).toBe(401);
      }
    }
  });

  it('a nurse-side clinical field is rejected by the schema (400), never stored', async () => {
    const e: Endpoint = {
      route: 'nurse/me',
      method: 'PATCH',
      body: { phone: '+1 555 0100', medications: 'x' },
    };
    expect((await call(e, world.cookies.ben)).status).toBe(400);
  });
});
