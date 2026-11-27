import { ID_PREFIXES, formatRecordId, yearInTimeZone, type IdKind } from '@carebridge/domain';

/**
 * The one Prisma capability the allocator needs. Structural, so this module
 * typechecks and unit-tests without the generated client; a PrismaClient or a
 * transaction client satisfies it.
 */
export interface SqlRunner {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
}

/**
 * Allocates the next EOC-YYYY-#### / REF-YYYY-#### code. The increment is a
 * single atomic upsert, so concurrent callers never get the same number.
 *
 * `timeZone` must be the business time zone read from SystemSetting
 * (`readSystemSettings(db).businessTimeZone`); the year is the calendar year
 * there, not in UTC. Pass a transaction client to roll the number back with
 * the surrounding work.
 */
export async function allocateRecordId(
  db: SqlRunner,
  kind: IdKind,
  timeZone: string,
  at: Date = new Date(),
): Promise<string> {
  const prefix = ID_PREFIXES[kind];
  const year = yearInTimeZone(at, timeZone);
  const rows = await db.$queryRaw<{ lastValue: number | bigint }[]>`
    INSERT INTO "IdSequence" ("prefix", "year", "lastValue", "updatedAt")
    VALUES (${prefix}, ${year}, 1, now())
    ON CONFLICT ("prefix", "year")
    DO UPDATE SET "lastValue" = "IdSequence"."lastValue" + 1, "updatedAt" = now()
    RETURNING "lastValue"`;
  const next = rows[0]?.lastValue;
  if (next === undefined) {
    throw new Error(`IdSequence upsert returned no row for ${prefix}-${year}`);
  }
  return formatRecordId(kind, year, Number(next));
}
