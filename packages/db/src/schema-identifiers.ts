/**
 * Minimal Prisma schema reader for the privacy test: lists every model, field,
 * enum and enum value name with its location. Deliberately simple and
 * dependency-free (no Prisma engine needed). It understands the subset of
 * syntax used in schema.prisma: `model` / `enum` / `type` / `view` blocks,
 * one declaration per line, `//` comments and `@@` block attributes.
 */

export type SchemaIdentifierKind = 'model' | 'field' | 'enum' | 'enumValue';

export interface SchemaIdentifier {
  readonly kind: SchemaIdentifierKind;
  readonly name: string;
  /** Owning model or enum for fields and enum values. */
  readonly parent?: string;
  readonly line: number;
}

const BLOCK_START = /^(model|enum|type|view)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{\s*$/;
const OTHER_BLOCK_START = /^(generator|datasource)\s+\w+\s*\{\s*$/;
const DECLARATION = /^([A-Za-z_][A-Za-z0-9_]*)\b/;

export function listSchemaIdentifiers(schema: string): SchemaIdentifier[] {
  const out: SchemaIdentifier[] = [];
  let block: { kind: 'model' | 'enum' | 'other'; name: string } | null = null;

  schema.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.replace(/\/\/.*$/, '').trim();
    const lineNo = index + 1;
    if (line === '') return;

    if (block === null) {
      const start = BLOCK_START.exec(line);
      if (start) {
        const [, keyword, name] = start as unknown as [string, string, string];
        const kind = keyword === 'enum' ? 'enum' : 'model';
        block = { kind, name };
        out.push({ kind, name, line: lineNo });
        return;
      }
      if (OTHER_BLOCK_START.test(line)) {
        block = { kind: 'other', name: '' };
        return;
      }
      throw new Error(`Unrecognised top-level schema line ${lineNo}: ${rawLine}`);
    }

    if (line === '}') {
      block = null;
      return;
    }
    if (block.kind === 'other' || line.startsWith('@@')) return;

    const decl = DECLARATION.exec(line);
    if (!decl) throw new Error(`Unrecognised declaration at line ${lineNo}: ${rawLine}`);
    out.push({
      kind: block.kind === 'enum' ? 'enumValue' : 'field',
      name: decl[1] as string,
      parent: block.name,
      line: lineNo,
    });
  });

  if (block !== null) throw new Error('Schema ended inside an unclosed block');
  return out;
}
