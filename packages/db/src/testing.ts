/**
 * Throwaway Postgres databases for automated tests (Stage 6).
 *
 *   - A template database, `carebridge_test_template`, holds the migrated
 *     schema (both migrations, triggers and CHECKs included). It is rebuilt
 *     only when the migration files change (a checksum is stored as the
 *     database comment).
 *   - Each test gets its own copy (CREATE DATABASE ... TEMPLATE), so tests
 *     never share rows and the append-only guards never need disabling.
 *
 * Every database this module creates or drops is named `carebridge_test_*`
 * (or `carebridge_e2e`); anything else is refused, so it can never touch the
 * development database. The server comes from DATABASE_URL (repo-root .env).
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const MIGRATIONS = fileURLToPath(new URL('../prisma/migrations', import.meta.url));
const ROOT_ENV = fileURLToPath(new URL('../../../.env', import.meta.url));
export const TEMPLATE_DATABASE = 'carebridge_test_template';
/** Serializes template rebuilds and clones (CREATE DATABASE needs an idle template). */
const ADMIN_LOCK_KEY = 7_221_906_002;

const SAFE_NAME = /^carebridge_(test_[a-z0-9_]+|e2e)$/;

function assertSafe(name: string): void {
  if (!SAFE_NAME.test(name)) {
    throw new Error(`refusing to create or drop database "${name}": not a test database`);
  }
}

/** DATABASE_URL from the environment or the repo-root .env. */
export function baseDatabaseUrl(): string {
  if (!process.env.DATABASE_URL && existsSync(ROOT_ENV)) process.loadEnvFile(ROOT_ENV);
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set (copy .env.example to .env)');
  return url;
}

/** The same server and credentials, another database. */
export function databaseUrl(name: string): string {
  const url = new URL(baseDatabaseUrl());
  url.pathname = `/${name}`;
  return url.toString();
}

function migrationFiles(): { name: string; sql: string }[] {
  return readdirSync(MIGRATIONS, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .map((name) => ({
      name,
      sql: readFileSync(`${MIGRATIONS}/${name}/migration.sql`, 'utf8'),
    }));
}

async function withAdmin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const client = new pg.Client({ connectionString: databaseUrl('postgres') });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [ADMIN_LOCK_KEY]);
    return await fn(client);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [ADMIN_LOCK_KEY]).catch(() => undefined);
    await client.end();
  }
}

const ident = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Builds (or reuses) the migrated template database. Safe to call concurrently. */
export async function ensureTemplateDatabase(): Promise<void> {
  const files = migrationFiles();
  const checksum = createHash('sha256')
    .update(files.map((f) => `${f.name}\n${f.sql}`).join('\n'))
    .digest('hex');
  await withAdmin(async (admin) => {
    const current = await admin.query<{ comment: string | null }>(
      `SELECT shobj_description(oid, 'pg_database') AS comment
         FROM pg_database WHERE datname = $1`,
      [TEMPLATE_DATABASE],
    );
    if (current.rows[0]?.comment === checksum) return;
    await admin.query(`DROP DATABASE IF EXISTS ${ident(TEMPLATE_DATABASE)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${ident(TEMPLATE_DATABASE)}`);
    const db = new pg.Client({ connectionString: databaseUrl(TEMPLATE_DATABASE) });
    await db.connect();
    try {
      for (const f of files) await db.query(f.sql);
    } finally {
      await db.end();
    }
    await admin.query(`COMMENT ON DATABASE ${ident(TEMPLATE_DATABASE)} IS '${checksum}'`);
  });
}

/** A fresh copy of the template under `name` (dropped first if it exists). */
export async function createTestDatabase(name: string): Promise<string> {
  assertSafe(name);
  await withAdmin(async (admin) => {
    await admin.query(`DROP DATABASE IF EXISTS ${ident(name)} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${ident(name)} TEMPLATE ${ident(TEMPLATE_DATABASE)}`);
  });
  return databaseUrl(name);
}

export async function dropTestDatabase(name: string): Promise<void> {
  assertSafe(name);
  await withAdmin((admin) => admin.query(`DROP DATABASE IF EXISTS ${ident(name)} WITH (FORCE)`));
}
