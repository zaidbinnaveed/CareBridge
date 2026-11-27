import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CLINICAL_KEYWORDS, clinicalKeywordsInIdentifier } from '@carebridge/domain';
import { describe, expect, it } from 'vitest';
import { listSchemaIdentifiers } from './schema-identifiers.ts';

// Privacy boundary #1: no clinical columns. Fails if any model, field, enum or
// enum value in schema.prisma is named after clinical content.

const schemaPath = fileURLToPath(new URL('../prisma/schema.prisma', import.meta.url));
const schema = readFileSync(schemaPath, 'utf8');

function clinicalViolations(schemaText: string): string[] {
  return listSchemaIdentifiers(schemaText).flatMap((id) => {
    const hits = clinicalKeywordsInIdentifier(id.name, CLINICAL_KEYWORDS);
    if (hits.length === 0) return [];
    const where = id.parent ? `${id.parent}.${id.name}` : id.name;
    return [`${id.kind} ${where} (line ${id.line}) matches: ${hits.join(', ')}`];
  });
}

describe('schema.prisma privacy boundary', () => {
  it('parses a realistic number of identifiers', () => {
    const ids = listSchemaIdentifiers(schema);
    expect(ids.filter((i) => i.kind === 'model').length).toBeGreaterThanOrEqual(50);
    expect(ids.filter((i) => i.kind === 'field').length).toBeGreaterThan(300);
  });

  it('has no model, field, enum or enum value named after clinical content', () => {
    expect(clinicalViolations(schema)).toEqual([]);
  });

  it('keeps the clinical-record flags the plan allows', () => {
    const fields = listSchemaIdentifiers(schema)
      .filter((i) => i.kind === 'field')
      .map((i) => `${i.parent}.${i.name}`);
    expect(fields).toEqual(
      expect.arrayContaining([
        'Episode.carePlanCreated',
        'Episode.questionnaireCompleted',
        'Shift.documentationComplete',
      ]),
    );
  });
});

describe('clinical field detector (self-test)', () => {
  it.each([
    ['field', 'model Member {\n  id String @id\n  primaryDiagnosis String\n}'],
    ['field', 'model Shift {\n  id String @id\n  vitals Json // sneaky\n}'],
    ['model', 'model Medication {\n  id String @id\n}'],
    ['enum value', 'enum TaskType {\n  HANDOFF\n  MEDICATION_REMINDER\n}'],
    ['field', 'model Visit {\n  id String @id\n  clinical_notes String\n}'],
  ])('catches a clinical %s', (_kind, bad) => {
    expect(clinicalViolations(bad)).not.toEqual([]);
  });

  it('ignores comments and block attributes', () => {
    const ok = 'model Episode {\n  id String @id // no diagnosis here\n  @@index([id])\n}';
    expect(clinicalViolations(ok)).toEqual([]);
  });

  it('refuses to silently skip lines it does not understand', () => {
    expect(() => listSchemaIdentifiers('model A {\n  id String\n')).toThrow();
    expect(() => listSchemaIdentifiers('weird top level line')).toThrow();
  });
});
