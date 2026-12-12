/**
 * Builders for the e2e suite. Every test creates its own nurses (through the
 * real sign-up, upload, verification and e-signature endpoints), so the
 * desktop and mobile projects run in parallel without sharing state. Staff
 * and nurse sessions for setup come from the test-mode-only session hook;
 * the sign-in screens themselves are covered by their own tests.
 */
import {
  expect,
  request as pwRequest,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from '@playwright/test';
import { totp } from './totp';

export const SITE_A = { latitude: 40.7506, longitude: -73.9972, accuracy: 8 };
export const SITE_B = { latitude: 40.7317, longitude: -73.9891, accuracy: 8 };
/** About 1.2 km north of site A: outside the 150 m geofence. */
export const FAR_A = { latitude: 40.7616, longitude: -73.9972, accuracy: 8 };

export const STAFF = {
  clinicalExec: 'clinical.exec@carebridge.test',
  opsExec: 'ops.exec@carebridge.test',
  coordinator: 'coordinator@carebridge.test',
  billing: 'billing@carebridge.test',
  auditor: 'auditor@carebridge.test',
} as const;

export const PDF = Buffer.from('%PDF-1.4\n% e2e test document\n');
export const BUSINESS_TZ = 'Asia/Karachi';

let counter = 0;
export const unique = (label: string) =>
  `${label}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const baseURL = (info: TestInfo) => String(info.project.use.baseURL);

/** An API client signed in through the test session hook. */
export async function apiAs(
  info: TestInfo,
  kind: 'nurse' | 'staff',
  email: string,
): Promise<APIRequestContext> {
  const ctx = await pwRequest.newContext({ baseURL: baseURL(info) });
  const r = await ctx.post('/api/test/session', { data: { kind, email } });
  expect(r.status(), `test session for ${email}`).toBe(200);
  return ctx;
}

/** A browser context (same device as the project) with a session cookie. */
export async function browserAs(
  browser: Browser,
  info: TestInfo,
  kind: 'nurse' | 'staff',
  email: string,
  options: {
    geolocation?: { latitude: number; longitude: number; accuracy: number };
    colorScheme?: 'light' | 'dark';
  } = {},
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    ...(info.project.use as BrowserContextOptions),
    ...(options.geolocation
      ? { geolocation: options.geolocation, permissions: ['geolocation'] }
      : {}),
    ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
  });
  const r = await ctx.request.post('/api/test/session', { data: { kind, email } });
  expect(r.status(), `test session for ${email}`).toBe(200);
  return ctx;
}

/** YYYY-MM-DD in the business time zone, `days` from now. */
export function businessDate(days = 0, from = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: BUSINESS_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(from.getTime() + days * 86_400_000));
}

export interface TestNurse {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly api: APIRequestContext;
}

/** Sign-up + email confirmation, then a session: an Applied nurse. */
export async function newApplicant(
  info: TestInfo,
  opts: { tier?: 'RN' | 'LPN' | 'CNA'; emailConsent?: boolean } = {},
): Promise<TestNurse> {
  const anon = await pwRequest.newContext({ baseURL: baseURL(info) });
  const idPrefix = unique('N');
  const legalName = `${idPrefix} Tester`;
  const email = `${idPrefix.toLowerCase()}@nurse.test`;
  const r = await anon.post('/api/auth/sign-up', {
    data: {
      legalName,
      email,
      phone: '+1 555 0150',
      roleTier: opts.tier ?? 'RN',
      password: E2E_PASSWORD,
      emailConsent: opts.emailConsent ?? true,
    },
  });
  expect(r.status()).toBe(202);
  const mail = (await (
    await anon.get(`/api/test/outbox?to=${encodeURIComponent(email)}`)
  ).json()) as { text: string }[];
  const token = /token=([\w-]+)/.exec(mail[0]?.text ?? '')?.[1];
  expect((await anon.post('/api/auth/verify-email', { data: { token } })).status()).toBe(200);
  await anon.dispose();
  const api = await apiAs(info, 'nurse', email);
  const me = await (await api.get('/api/nurse/me')).json();
  expect(me.displayName).toBe(legalName);
  return { id: me.id, email, displayName: legalName, api };
}

/** The password every e2e applicant signs up with. */
export const E2E_PASSWORD = 'E2e passphrase long enough!';

/**
 * Enrols an authenticator for a nurse created through the test session hook
 * (which skips MFA), by signing in for real. Returns the TOTP secret. The
 * enrolment uses the PREVIOUS 30-second step, so a code for the current step
 * is still unused afterwards (codes are never accepted twice).
 */
export async function enrolMfa(info: TestInfo, email: string): Promise<string> {
  const ctx = await pwRequest.newContext({ baseURL: baseURL(info) });
  const signIn = await ctx.post('/api/auth/nurse/sign-in', {
    data: { email, password: E2E_PASSWORD },
  });
  expect(await signIn.json()).toEqual({ next: 'MFA_ENROL' });
  const { secret } = (await (await ctx.post('/api/auth/nurse/mfa/enrol')).json()) as {
    secret: string;
  };
  const verify = await ctx.post('/api/auth/nurse/mfa/verify', {
    data: { code: totp(secret, new Date(Date.now() - 30_000)) },
  });
  expect(verify.status()).toBe(200);
  await ctx.dispose();
  return secret;
}

export async function uploadCredential(
  nurse: TestNurse,
  type: 'licence' | 'cpr' | 'tb' | 'background',
  expiresOn: string,
) {
  const r = await nurse.api.post(`/api/nurse/credentials/${type}/documents`, {
    multipart: {
      file: { name: `${type}.pdf`, mimeType: 'application/pdf', buffer: PDF },
      issuedOn: '2026-01-02',
      expiresOn,
    },
  });
  expect(r.status(), `upload ${type}: ${await r.text()}`).toBe(201);
}

export async function signAgreement(nurse: TestNurse, kind: 'privacy' | 'contractor') {
  const r = await nurse.api.post(`/api/nurse/agreements/${kind}/sign`);
  expect(r.status(), await r.text()).toBe(200);
  const envelopeId = String((await r.json()).signingUrl)
    .split('/')
    .at(-1);
  const signed = await nurse.api.post(`/api/dev/fake-esign/${envelopeId}`, {
    form: { decision: 'sign' },
    maxRedirects: 0,
  });
  expect(signed.status()).toBe(303);
}

/** A fresh nurse taken all the way to Bench Approved, with an hourly rate. */
export async function newBenchNurse(
  info: TestInfo,
  opts: {
    tier?: 'RN' | 'LPN' | 'CNA';
    expiries?: Partial<Record<'licence' | 'cpr' | 'tb' | 'background', string>>;
    taxForms?: boolean;
    emailConsent?: boolean;
  } = {},
): Promise<TestNurse> {
  const nurse = await newApplicant(info, opts);
  for (const type of ['licence', 'cpr', 'tb', 'background'] as const) {
    await uploadCredential(nurse, type, opts.expiries?.[type] ?? '2029-06-30');
  }
  const ce = await apiAs(info, 'staff', STAFF.clinicalExec);
  for (const type of ['licence', 'cpr', 'tb', 'background']) {
    const r = await ce.post(`/api/staff/nurses/${nurse.id}/credentials/${type}/review`, {
      data: { decision: 'VERIFY' },
    });
    expect(r.status(), await r.text()).toBe(200);
  }
  await signAgreement(nurse, 'privacy');
  await signAgreement(nurse, 'contractor');
  expect((await (await nurse.api.get('/api/nurse/me')).json()).stage).toBe('BENCH_APPROVED');
  const rate = await ce.post(`/api/staff/nurses/${nurse.id}/hourly-rate`, {
    data: { hourlyRateCents: 5000 },
  });
  expect(rate.status()).toBe(200);
  if (opts.taxForms) {
    await nurse.api.post('/api/nurse/tax-forms', {
      multipart: { file: { name: 'tax.pdf', mimeType: 'application/pdf', buffer: PDF } },
    });
    expect(
      (
        await ce.post(`/api/staff/nurses/${nurse.id}/tax-forms/review`, {
          data: { decision: 'VERIFY' },
        })
      ).status(),
    ).toBe(200);
  }
  await ce.dispose();
  return nurse;
}

export async function episodes(
  staff: APIRequestContext,
): Promise<{ id: string; episodeCode: string }[]> {
  const list = (await (await staff.get('/api/staff/episodes')).json()) as {
    id: string;
    episodeCode: string;
  }[];
  return list.sort((a, b) => a.episodeCode.localeCompare(b.episodeCode));
}

/** Coordinator creates a shift starting `startInMin` from now and assigns it. */
export async function assignedShift(
  info: TestInfo,
  nurse: TestNurse,
  opts: {
    startInMin?: number;
    /** Exact start (ISO); overrides startInMin. */
    startsAt?: string;
    hours?: number;
    episode?: 0 | 1;
    tier?: 'RN' | 'LPN' | 'CNA';
    replacementRequired?: boolean;
  } = {},
): Promise<{ id: string; episodeId: string; startsAt: string; endsAt: string }> {
  const cc = await apiAs(info, 'staff', STAFF.coordinator);
  const eps = await episodes(cc);
  const start = opts.startsAt
    ? new Date(opts.startsAt)
    : new Date(Date.now() + (opts.startInMin ?? 5) * 60_000);
  const end = new Date(start.getTime() + (opts.hours ?? 12) * 3_600_000);
  const created = await cc.post('/api/staff/shifts', {
    data: {
      episodeId: eps[opts.episode ?? 0]!.id,
      roleTier: opts.tier ?? 'RN',
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
      replacementRequired: opts.replacementRequired ?? false,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const shift = await created.json();
  const assigned = await cc.post(`/api/staff/shifts/${shift.id}/assign`, {
    data: { nurseId: nurse.id, acknowledgeFatigueWarning: true },
  });
  expect(assigned.status(), await assigned.text()).toBe(200);
  await cc.dispose();
  return {
    id: shift.id,
    episodeId: shift.episodeId,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
  };
}

/** The test-mode clock header: makes server-side "now" this instant for one context. */
export const at = (when: Date | string) => ({
  'x-carebridge-test-now': typeof when === 'string' ? when : when.toISOString(),
});

/** Navigates and waits until React is interactive (clicks before hydration do nothing). */
export async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => document.documentElement.dataset.hydrated === '1');
}
