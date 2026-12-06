import { createTestDatabase, ensureTemplateDatabase } from '@carebridge/db/testing';

const name = process.env.CAREBRIDGE_E2E_DATABASE;
if (!name?.startsWith('carebridge_test_e2e_')) throw new Error('Missing e2e database name');
await ensureTemplateDatabase();
await createTestDatabase(name);
