/**
 * A minimal PDF 1.4 writer for text documents (the remittance summary,
 * N-6.3). Standard Type 1 fonts (Helvetica, Helvetica-Bold) need no
 * embedding, so this needs no dependency. Text is limited to printable
 * ASCII; anything else is replaced with "?".
 */

export interface PdfLine {
  readonly text: string;
  readonly size?: number;
  readonly bold?: boolean;
  /** Extra space above this line, in points. */
  readonly gapBefore?: number;
  /** Right-aligned second column (amounts). */
  readonly right?: string;
}

const PAGE_W = 595; // A4 in points
const PAGE_H = 842;
const MARGIN = 56;

const ascii = (s: string) => s.replace(/[^\x20-\x7e]/g, '?');
const escapePdf = (s: string) => ascii(s).replace(/[\\()]/g, (c) => `\\${c}`);

/** Approximate Helvetica width (average glyph 0.5 em), enough to right-align short numbers. */
const textWidth = (s: string, size: number) => s.length * size * 0.5;

export function renderTextPdf(title: string, lines: readonly PdfLine[]): Uint8Array {
  const pages: string[] = [];
  let ops: string[] = [];
  let y = PAGE_H - MARGIN;
  const flush = () => {
    pages.push(ops.join('\n'));
    ops = [];
    y = PAGE_H - MARGIN;
  };
  for (const line of lines) {
    const size = line.size ?? 11;
    const step = size * 1.4 + (line.gapBefore ?? 0);
    if (y - step < MARGIN) flush();
    y -= step;
    const font = line.bold ? '/F2' : '/F1';
    ops.push(`BT ${font} ${size} Tf ${MARGIN} ${y.toFixed(1)} Td (${escapePdf(line.text)}) Tj ET`);
    if (line.right !== undefined) {
      const x = PAGE_W - MARGIN - textWidth(ascii(line.right), size);
      ops.push(
        `BT ${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${escapePdf(line.right)}) Tj ET`,
      );
    }
  }
  flush();

  // Objects: 1 catalog, 2 pages, 3 font, 4 bold font, 5 info, then (page, content) pairs.
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 6 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] =
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  objects[5] = `<< /Title (${escapePdf(title)}) /Producer (CareBridge) >>`;
  pages.forEach((content, i) => {
    const pageId = 6 + i * 2;
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] =
      `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(out, 'latin1');
    out += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    out += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(out, 'latin1'));
}
