import { describe, expect, it } from 'vitest';
import { base32Decode, base32Encode, hotp, otpauthUri, totpStep, verifyTotp } from './totp.ts';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  hashPasswordSync,
  sha256,
  verifyPassword,
} from './crypto.ts';

// RFC 6238 appendix B: SHA1 secret "12345678901234567890", 8-digit codes.
const RFC_SECRET = new TextEncoder().encode('12345678901234567890');
const RFC_VECTORS: [number, string][] = [
  [59, '94287082'],
  [1111111109, '07081804'],
  [1111111111, '14050471'],
  [1234567890, '89005924'],
  [2000000000, '69279037'],
  [20000000000, '65353130'],
];

describe('TOTP (RFC 6238)', () => {
  it.each(RFC_VECTORS)('matches the RFC test vector at T=%i', (seconds, code) => {
    expect(hotp(RFC_SECRET, totpStep(new Date(seconds * 1000)), 8)).toBe(code);
  });

  it('base32 round-trips', () => {
    expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')).toEqual(RFC_SECRET);
  });

  it('accepts one step of clock drift and refuses replays', () => {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const at = new Date(1_111_111_111_000);
    const code = hotp(RFC_SECRET, totpStep(at));
    const step = verifyTotp(secret, code, new Date(at.getTime() + 30_000), null);
    expect(step).toBe(totpStep(at));
    expect(verifyTotp(secret, code, at, step)).toBeNull(); // replay
    expect(verifyTotp(secret, code, new Date(at.getTime() + 90_000), null)).toBeNull(); // too old
    expect(verifyTotp(secret, '12345', at, null)).toBeNull();
  });

  it('builds an otpauth URI for authenticator apps', () => {
    expect(otpauthUri('ABC', 'nina@nurse.test')).toBe(
      'otpauth://totp/CareBridge%3Anina%40nurse.test?secret=ABC&issuer=CareBridge&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('password hashing and secrets', () => {
  it('scrypt hashes verify and differ per salt', async () => {
    const a = await hashPassword('correct horse battery');
    const b = hashPasswordSync('correct horse battery');
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$131072\$8\$1\$/);
    expect(await verifyPassword('correct horse battery', a)).toBe(true);
    expect(await verifyPassword('correct horse battery', b)).toBe(true);
    expect(await verifyPassword('wrong horse battery', a)).toBe(false);
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });

  it('MFA secrets are encrypted at rest and tamper-evident', () => {
    const key = new Uint8Array(32).fill(1);
    const sealed = encryptSecret('JBSWY3DPEHPK3PXP', key);
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(sealed, key)).toBe('JBSWY3DPEHPK3PXP');
    const tampered = sealed.slice(0, -2) + (sealed.endsWith('A') ? 'BB' : 'AA');
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('tokens are stored as SHA-256 hashes', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
