/** Vitest global setup (CAREBRIDGE_TEST_DB=postgres only): builds the migrated template once. */
import { ensureTemplateDatabase } from '@carebridge/db/testing';

export default async function setup(): Promise<void> {
  await ensureTemplateDatabase();
}
