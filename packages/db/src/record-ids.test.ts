import { describe, expect, it } from 'vitest';
import { allocateRecordId, type SqlRunner } from './record-ids.ts';

// Unit test with a fake SQL runner. The real atomicity (ON CONFLICT upsert)
// is covered by the database integration test, which needs Postgres.

function fakeRunner(lastValues: number[]) {
  const calls: { sql: string; values: unknown[] }[] = [];
  const runner: SqlRunner = {
    $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]) {
      calls.push({ sql: query.join('?'), values });
      const next = lastValues.shift();
      return Promise.resolve((next === undefined ? [] : [{ lastValue: next }]) as T);
    },
  };
  return { runner, calls };
}

describe('allocateRecordId', () => {
  it('formats the counter returned by the upsert', async () => {
    const { runner, calls } = fakeRunner([1]);
    const id = await allocateRecordId(
      runner,
      'episode',
      'Asia/Karachi',
      new Date('2027-03-01T10:00Z'),
    );
    expect(id).toBe('EOC-2027-0001');
    expect(calls[0]?.values).toEqual(['EOC', 2027]);
    expect(calls[0]?.sql).toContain('ON CONFLICT');
  });

  it('uses the business-time-zone year: 00:30 PKT on 1 January is the new year', async () => {
    const { runner, calls } = fakeRunner([5]);
    const id = await allocateRecordId(
      runner,
      'referral',
      'Asia/Karachi',
      new Date('2026-12-31T19:30Z'),
    );
    expect(id).toBe('REF-2027-0005');
    expect(calls[0]?.values).toEqual(['REF', 2027]);
  });

  it('keeps the year for 23:30 PKT on 31 December', async () => {
    const { runner } = fakeRunner([3]);
    expect(
      await allocateRecordId(runner, 'episode', 'Asia/Karachi', new Date('2026-12-31T18:30Z')),
    ).toBe('EOC-2026-0003');
  });

  it('grows past 9,999', async () => {
    const { runner } = fakeRunner([10000]);
    expect(
      await allocateRecordId(runner, 'episode', 'Asia/Karachi', new Date('2027-06-01T00:00Z')),
    ).toBe('EOC-2027-10000');
  });

  it('accepts a bigint counter', async () => {
    const runner: SqlRunner = {
      $queryRaw<T>() {
        return Promise.resolve([{ lastValue: 12n }] as T);
      },
    };
    expect(
      await allocateRecordId(runner, 'episode', 'Asia/Karachi', new Date('2027-06-01T00:00Z')),
    ).toBe('EOC-2027-0012');
  });

  it('throws if the upsert returns no row', async () => {
    const { runner } = fakeRunner([]);
    await expect(allocateRecordId(runner, 'episode', 'Asia/Karachi')).rejects.toThrow(/no row/);
  });
});
