import { CLINICAL_KEYWORDS, clinicalKeywordsInIdentifier } from '@carebridge/domain';
import { expect, test } from '@playwright/test';
import { staffWhen } from '../support/flows';
import { BUSINESS_TZ, STAFF, browserAs, newBenchNurse, open } from '../support/world';

function keyPaths(value: unknown, prefix = ''): string[] {
  if (Array.isArray(value)) return value.flatMap((v) => keyPaths(v, `${prefix}[]`));
  if (value === null || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([k, v]) => {
    const p = prefix ? `${prefix}.${k}` : k;
    return [p, ...keyPaths(v, p)];
  });
}

/**
 * Acceptance criterion 2 (N-3.1 to N-3.3, BR-1): a Bench Approved nurse is
 * assigned a shift and sees it, with address and instructions but no clinical
 * fields in any API response.
 */
test('AC-2 a Bench Approved nurse is assigned a shift and sees address and instructions, never clinical fields', async ({
  browser,
}, info) => {
  test.setTimeout(120_000);
  const nurse = await newBenchNurse(info);

  // The coordinator creates the shift and assigns the nurse in the Operations screens.
  const day = 3 + Math.floor(Math.random() * 20);
  const minute = String(Math.floor(Math.random() * 60)).padStart(2, '0');
  const local = `${new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + day * 86_400_000))}T07:${minute}`;
  const staff = await browserAs(browser, info, 'staff', STAFF.coordinator);
  const ops = await staff.newPage();
  await open(ops, '/ops/shifts');
  await ops.getByLabel('Episode').selectOption({ index: 0 });
  await ops.getByLabel('Role', { exact: true }).selectOption('RN');
  await ops.getByLabel('Start (business time)').fill(local);
  await ops.getByLabel('Length (hours)').fill('10');
  await ops.getByRole('button', { name: 'Create shift' }).click();
  const startIso = await ops.evaluate(
    ([l, tz]) => {
      // Same conversion the form uses: wall time in the business zone -> UTC.
      const guess = new Date(`${l}:00Z`);
      const p = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      }).formatToParts(guess);
      const g = (t: string) => p.find((x) => x.type === t)?.value;
      const seen = new Date(
        `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}:00Z`,
      );
      return new Date(guess.getTime() - (seen.getTime() - guess.getTime())).toISOString();
    },
    [local, BUSINESS_TZ] as const,
  );
  const region = ops
    .getByRole('region', { name: new RegExp(`^Shift EOC-\\d{4}-\\d{4}, ${staffWhen(startIso)}$`) })
    .first();
  await expect(region).toBeVisible();
  await region.getByLabel('Nurse').selectOption({ label: `${nurse.displayName} (RN)` });
  await region.getByRole('button', { name: 'Assign' }).click();
  await expect(region.getByText(nurse.displayName, { exact: true })).toBeVisible();
  await staff.close();

  // The nurse sees it in the schedule and opens the detail.
  const ctx = await browserAs(browser, info, 'nurse', nurse.email);
  const page = await ctx.newPage();
  await open(page, '/nurse/schedule');
  await page
    .getByRole('link', { name: /Margaret · Sampletown/ })
    .first()
    .click();
  await expect(page.getByText('100 Example Street')).toBeVisible();
  await expect(page.getByText(/Use side entrance/)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Open in maps' })).toBeVisible();

  // No clinical field in any nurse API response (schema-level check on the live DTOs).
  const shiftId = page.url().split('/').at(-1) as string;
  for (const path of [
    '/api/nurse/shifts',
    `/api/nurse/shifts/${shiftId}`,
    '/api/nurse/me',
    '/api/nurse/credentials',
  ]) {
    const body = await (await page.request.get(path)).json();
    const hits = keyPaths(body).flatMap((p) => clinicalKeywordsInIdentifier(p, CLINICAL_KEYWORDS));
    expect(hits, path).toEqual([]);
    expect(JSON.stringify(body), path).not.toMatch(
      /lastName|maskedName|legalHold|diagnos|medication/i,
    );
  }
  await ctx.close();
});
