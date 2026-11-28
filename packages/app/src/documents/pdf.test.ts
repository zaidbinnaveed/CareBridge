import { describe, expect, it } from 'vitest';
import { renderTextPdf } from './pdf.ts';

const text = (b: Uint8Array) => Buffer.from(b).toString('latin1');

describe('renderTextPdf (N-6.3 remittance)', () => {
  it('produces a structurally valid PDF whose xref offsets point at each object', () => {
    const pdf = text(renderTextPdf('Remittance', [{ text: 'Hello (world)', right: 'Rs 12,500' }]));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    const startxref = Number(/startxref\n(\d+)/.exec(pdf)?.[1]);
    expect(pdf.slice(startxref, startxref + 4)).toBe('xref');
    const entries = [...pdf.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) =>
      Number(m[1]),
    );
    entries.forEach((offset, i) =>
      expect(pdf.slice(offset).startsWith(`${i + 1} 0 obj`)).toBe(true),
    );
    expect(pdf).toContain('(Hello \\(world\\)) Tj');
  });

  it('paginates long documents and replaces non-ASCII text', () => {
    const lines = Array.from({ length: 120 }, (_, i) => ({ text: `Line ${i} café` }));
    const pdf = text(renderTextPdf('Long', lines));
    expect(/\/Count (\d+)/.exec(pdf)?.[1]).toBe('3');
    expect(pdf).toContain('caf?');
  });
});
