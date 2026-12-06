import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.ts';

export function createPrismaClient(databaseUrl: string | undefined = process.env.DATABASE_URL) {
  if (!databaseUrl) throw new Error('DATABASE_URL is not set');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
}

export type Db = ReturnType<typeof createPrismaClient>;

// Session locks span the job's separate application transactions. Closing the
// dedicated connection releases the lock, including when a worker exits.
export async function withJobLock<T>(
  databaseUrl: string,
  name: string,
  run: () => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ connectionString: databaseUrl });
  client.on('error', (error) => console.error('[carebridge job lock]', error));
  try {
    await client.connect();
    await client.query('SELECT pg_advisory_lock(7221906, hashtext($1))', [name]);
    return await run();
  } finally {
    await client.end();
  }
}
