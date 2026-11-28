/**
 * Writes the PWA icons (public/icons/*.png): a white cross on the brand blue.
 * Plain PNG encoding with node:zlib, so no image dependency is needed.
 * Run: node scripts/make-icons.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const BLUE = [0x0b, 0x5c, 0xad];
const WHITE = [0xff, 0xff, 0xff];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** `inset` = fraction of the size kept clear around the cross (maskable icons need more). */
function icon(size: number, inset: number, rounded: boolean): Buffer {
  const rows: Buffer[] = [];
  const arm = size * (1 - 2 * inset);
  const thick = arm * 0.3;
  const c = size / 2;
  const radius = size * 0.18;
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const inCross =
        (Math.abs(x + 0.5 - c) <= thick / 2 && Math.abs(y + 0.5 - c) <= arm / 2) ||
        (Math.abs(y + 0.5 - c) <= thick / 2 && Math.abs(x + 0.5 - c) <= arm / 2);
      // Rounded-square mask for the "any" icon; full bleed for maskable.
      const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0);
      const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
      const outside = rounded && dx * dx + dy * dy > radius * radius;
      const [r, g, b] = inCross ? WHITE : BLUE;
      row.set([r as number, g as number, b as number, outside ? 0 : 255], 1 + x * 4);
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8); // 8-bit RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'icon-192.png'), icon(192, 0.22, true));
writeFileSync(join(out, 'icon-512.png'), icon(512, 0.22, true));
writeFileSync(join(out, 'icon-maskable-512.png'), icon(512, 0.3, false));
writeFileSync(join(out, 'apple-touch-icon.png'), icon(180, 0.22, false));
console.log('icons written to', out);
