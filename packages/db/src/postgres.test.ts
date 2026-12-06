import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPrismaClient, type Db } from './client.ts';
import { allocateRecordId } from './record-ids.ts';
import { readSystemSettings } from './settings.ts';
import { createTestDatabase, dropTestDatabase, ensureTemplateDatabase } from './testing.ts';

describe.runIf(process.env.CAREBRIDGE_TEST_DB === 'postgres')('Postgres migrations', () => {
  const name = 'carebridge_test_integrity_' + randomUUID().replaceAll('-', '');
  let db: Db;

  beforeAll(async () => {
    await ensureTemplateDatabase();
    const databaseUrl = await createTestDatabase(name);
    db = createPrismaClient(databaseUrl);
    execFileSync(process.execPath, ['prisma/seed.ts'], {
      env: { ...process.env, DATABASE_URL: databaseUrl, ALLOW_REAL_PHI: 'false' },
    });
  }, 60_000);

  afterAll(async () => {
    try {
      await db?.$disconnect();
    } finally {
      await dropTestDatabase(name);
    }
  }, 60_000);

  it('reads the seeded settings and assigns unique record IDs across the Karachi year boundary', async () => {
    const settings = await readSystemSettings(db);
    expect(settings).toMatchObject({ businessTimeZone: 'Asia/Karachi', currency: 'PKR' });
    const before = new Date('2031-12-31T18:59:59Z');
    const after = new Date('2031-12-31T19:00:00Z');
    const allocate = (at: Date) => allocateRecordId(db, 'referral', settings.businessTimeZone, at);
    expect(await allocate(before)).toBe('REF-2031-0001');
    const ids = await Promise.all(Array.from({ length: 20 }, () => allocate(after)));
    expect(ids.sort()).toEqual(
      Array.from({ length: 20 }, (_, i) => 'REF-2032-' + String(i + 1).padStart(4, '0')),
    );
  }, 30_000);

  it.each(['LedgerEntry', 'PointsLedger', 'AuditLog'])(
    'blocks TRUNCATE on %s',
    async (table) => {
      // The table name comes from the fixed list above.
      await expect(db.$executeRawUnsafe(`TRUNCATE "${table}"`)).rejects.toThrow(/append-only/);
    },
    30_000,
  );

  it('blocks updates and deletes on existing append-only rows', async () => {
    const audit = await db.auditLog.create({
      data: { actorType: 'SYSTEM', action: 'integrity.test', entityType: 'Test' },
    });
    await expect(
      db.$executeRaw`UPDATE "AuditLog" SET "action" = 'changed' WHERE "id" = ${audit.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    await expect(
      db.$executeRaw`DELETE FROM "AuditLog" WHERE "id" = ${audit.id}::uuid`,
    ).rejects.toThrow(/append-only/);
    const ledger = await db.ledgerEntry.findFirstOrThrow();
    await expect(
      db.$executeRaw`DELETE FROM "LedgerEntry" WHERE "id" = ${ledger.id}::uuid`,
    ).rejects.toThrow(/append-only/);
  }, 30_000);

  it('blocks hard deletes under legal hold and rejects invalid episode codes', async () => {
    const episode = await db.episode.findFirstOrThrow();
    await db.episode.update({ where: { id: episode.id }, data: { legalHold: true } });
    await expect(
      db.$executeRaw`DELETE FROM "Episode" WHERE "id" = ${episode.id}::uuid`,
    ).rejects.toThrow(/under legal hold/);
    await expect(
      db.$executeRaw`UPDATE "Episode" SET "episodeCode" = 'invalid' WHERE "id" = ${episode.id}::uuid`,
    ).rejects.toThrow(/Episode_code_format/);
  }, 30_000);

  it('enforces shift duration and allows reassignment only after release', async () => {
    const episode = await db.episode.findFirstOrThrow();
    const staff = await db.staffUser.findFirstOrThrow();
    const nurses = await db.nurseProfile.findMany({ take: 2 });
    const startsAt = new Date('2031-01-01T00:00:00Z');
    await expect(db.$executeRaw`
      INSERT INTO "Shift" ("id", "episodeId", "roleTier", "startsAt", "endsAt", "updatedAt")
      VALUES (${randomUUID()}::uuid, ${episode.id}::uuid, 'RN', ${startsAt},
        ${new Date('2031-01-01T07:59:00Z')}, now())`).rejects.toThrow(/Shift_length_8_to_16h/);
    const shift = await db.shift.create({
      data: {
        episodeId: episode.id,
        roleTier: 'RN',
        startsAt,
        endsAt: new Date('2031-01-01T08:00:00Z'),
      },
    });
    const assign = (nurseId: string) =>
      db.shiftAssignment.create({ data: { nurseId, shiftId: shift.id, assignedById: staff.id } });
    const first = await assign(nurses[0]!.id);
    await expect(assign(nurses[1]!.id)).rejects.toMatchObject({ code: 'P2002' });
    await db.shiftAssignment.update({ where: { id: first.id }, data: { status: 'RELEASED' } });
    await expect(assign(nurses[1]!.id)).resolves.toMatchObject({ status: 'ASSIGNED' });
  }, 30_000);
});
