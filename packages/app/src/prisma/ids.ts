/**
 * Monotonic UUIDv7 (RFC 9562, "method 1": a 12-bit counter in rand_a).
 *
 * Every id this process generates sorts after the previous one, even within
 * the same millisecond. The Prisma repositories order unsorted lists by id,
 * which reproduces the in-memory store's insertion order exactly, whatever
 * the (possibly frozen, in tests) application clock says. The timestamp is
 * the real wall clock: ids are not business data.
 */
import { randomBytes } from 'node:crypto';

let lastMs = 0;
let counter = 0;

export function uuidv7(): string {
  let ms = Date.now();
  if (ms <= lastMs) {
    ms = lastMs;
    counter++;
    if (counter > 0xfff) {
      // Counter exhausted within one millisecond: borrow the next one.
      ms = lastMs + 1;
      counter = 0;
    }
  } else {
    // Start low in a fresh millisecond so the counter has room to grow.
    counter = randomBytes(1)[0]! & 0x7f;
  }
  lastMs = ms;

  const bytes = randomBytes(16);
  const time = BigInt(ms);
  for (let i = 0; i < 6; i++) bytes[i] = Number((time >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = 0x70 | ((counter >> 8) & 0x0f); // version 7 + counter high bits
  bytes[7] = counter & 0xff;
  bytes[8] = 0x80 | (bytes[8]! & 0x3f); // RFC 9562 variant
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
