import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DOMAIN_ENUMS } from '@carebridge/domain';
import { describe, expect, it } from 'vitest';
import { listSchemaIdentifiers } from './schema-identifiers.ts';

// The domain package keeps its own copies of the database enums (it must not
// depend on this package). This test fails if they drift from schema.prisma.

const ids = listSchemaIdentifiers(
  readFileSync(fileURLToPath(new URL('../prisma/schema.prisma', import.meta.url)), 'utf8'),
);
const schemaEnum = (name: string) =>
  ids.filter((i) => i.kind === 'enumValue' && i.parent === name).map((i) => i.name);

describe('domain enums match schema.prisma', () => {
  it.each(Object.entries(DOMAIN_ENUMS))('%s', (name, values) => {
    expect(schemaEnum(name), `enum ${name} missing from schema`).not.toEqual([]);
    expect(schemaEnum(name)).toEqual([...values]);
  });
});
