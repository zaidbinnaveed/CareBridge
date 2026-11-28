/** RFC 6238 TOTP for the e2e suite (same algorithm as packages/app/src/auth/totp.ts). */
import { createHmac } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Decode(input: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of input.replace(/=+$/, '').toUpperCase()) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function totp(secret: string, at = new Date()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at.getTime() / 30_000)));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const o = (mac[mac.length - 1] as number) & 0x0f;
  const code =
    (((mac[o] as number) & 0x7f) << 24) |
    ((mac[o + 1] as number) << 16) |
    ((mac[o + 2] as number) << 8) |
    (mac[o + 3] as number);
  return String(code % 1_000_000).padStart(6, '0');
}
