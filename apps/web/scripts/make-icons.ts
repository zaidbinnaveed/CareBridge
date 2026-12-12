/**
 * Writes the PWA icons (public/icons/*.png): the CareBridge connection mark.
 * Plain PNG encoding with node:zlib, so no image dependency is needed.
 * Run: node scripts/make-icons.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const BLUE = [0x40, 0x37, 0xcd];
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

const paths = [
  [
    [5, 14],
    [15, 4],
    [27, 4],
    [27, 10],
    [18, 10],
    [11, 17],
    [11, 24],
    [5, 24],
  ],
  [
    [31, 22],
    [21, 32],
    [9, 32],
    [9, 26],
    [18, 26],
    [25, 19],
    [25, 12],
    [31, 12],
  ],
  [
    [13, 20],
    [20, 13],
    [24, 17],
    [17, 24],
  ],
] as const;

function inMark(x: number, y: number) {
  return paths.some((path) => {
    let inside = false;
    for (let i = 0; i < path.length; i++) {
      const [ax, ay] = path[i]!;
      const [bx, by] = path[(i + 1) % path.length]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
        inside = !inside;
      }
    }
    return inside;
  });
}

function icon(size: number, scale: number, rounded: boolean): Buffer {
  const rows: Buffer[] = [];
  const radius = size * 0.18;
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4);
    for (let x = 0; x < size; x++) {
      const samples = size < 64 ? [0.125, 0.375, 0.625, 0.875] : [0.25, 0.75];
      let hits = 0;
      for (const sy of samples) {
        for (const sx of samples) {
          if (
            inMark(
              18 + (((x + sx) / size - 0.5) * 36) / scale,
              18 + (((y + sy) / size - 0.5) * 36) / scale,
            )
          )
            hits++;
        }
      }
      const coverage = hits / samples.length ** 2;
      // Rounded-square mask for the "any" icon; full bleed for maskable.
      const dx = Math.max(radius - x - 0.5, x + 0.5 - (size - radius), 0);
      const dy = Math.max(radius - y - 0.5, y + 0.5 - (size - radius), 0);
      const outside = rounded && dx * dx + dy * dy > radius * radius;
      const color = BLUE.map((value, i) => Math.round(value + (WHITE[i]! - value) * coverage));
      row.set([...color, outside ? 0 : 255], 1 + x * 4);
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
const faviconSizes = [16, 32, 48];
const faviconImages = faviconSizes.map((size) => {
  const data = icon(size, 0.79, true);
  writeFileSync(join(out, `favicon-${size}.png`), data);
  return data;
});
const icoHeader = Buffer.alloc(6 + faviconSizes.length * 16);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(faviconSizes.length, 4);
let offset = icoHeader.length;
for (const [i, image] of faviconImages.entries()) {
  const entry = 6 + 16 * i;
  icoHeader[entry] = icoHeader[entry + 1] = faviconSizes[i]!;
  icoHeader.writeUInt16LE(1, entry + 4);
  icoHeader.writeUInt16LE(32, entry + 6);
  icoHeader.writeUInt32LE(image.length, entry + 8);
  icoHeader.writeUInt32LE(offset, entry + 12);
  offset += image.length;
}
writeFileSync(
  join(out, '..', '..', 'app', 'favicon.ico'),
  Buffer.concat([icoHeader, ...faviconImages]),
);
writeFileSync(join(out, 'icon-192.png'), icon(192, 0.78, true));
writeFileSync(join(out, 'icon-512.png'), icon(512, 0.78, true));
writeFileSync(join(out, 'icon-maskable-512.png'), icon(512, 0.62, false));
writeFileSync(join(out, 'apple-touch-icon.png'), icon(180, 0.72, false));
