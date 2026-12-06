import { dropTestDatabase } from '@carebridge/db/testing';

// Playwright starts the web server before global setup. The launcher creates
// the database before starting Next; this hook cleans it after the tests.
export default function setup() {
  const name = process.env.CAREBRIDGE_E2E_DATABASE;
  if (!name?.startsWith('carebridge_test_e2e_')) throw new Error('Missing e2e database name');
  return () => dropTestDatabase(name);
}
