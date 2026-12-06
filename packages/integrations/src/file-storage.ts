/**
 * Private object storage (credential documents, remittance PDFs). SeaweedFS
 * locally, any S3-compatible bucket later. Objects are never public: they are
 * read only through short-lived signed URLs (privacy boundary #6).
 */
import { IntegrationError, systemClock, type Clock } from './support.ts';

/** Signed URLs live at most this long. */
export const MAX_SIGNED_URL_SECONDS = 15 * 60;
export const DEFAULT_SIGNED_URL_SECONDS = 5 * 60;

export interface PutObjectInput {
  readonly key: string;
  readonly body: Uint8Array;
  readonly contentType: string;
}

export interface StoredObjectInfo {
  readonly key: string;
  readonly contentType: string;
  readonly sizeBytes: number;
}

export interface FileStorage {
  putObject(input: PutObjectInput): Promise<StoredObjectInfo>;
  headObject(key: string): Promise<StoredObjectInfo | null>;
  /** Server-side read (streamed to an authorised user by the API, e.g. a remittance PDF). */
  getObject(key: string): Promise<{ body: Uint8Array; contentType: string } | null>;
  /** Short-lived download URL; `expiresInSeconds` is capped at MAX_SIGNED_URL_SECONDS. */
  getSignedUrl(
    key: string,
    options?: { expiresInSeconds?: number },
  ): Promise<{ url: string; expiresAt: Date }>;
  deleteObject(key: string): Promise<void>;
}

const KEY_PATTERN = /^[a-z0-9][a-z0-9/_.-]*$/i;

export class FakeFileStorage implements FileStorage {
  readonly #objects = new Map<string, { body: Uint8Array; contentType: string }>();
  readonly #clock: Clock;

  constructor(clock: Clock = systemClock) {
    this.#clock = clock;
  }

  async putObject(input: PutObjectInput): Promise<StoredObjectInfo> {
    if (!KEY_PATTERN.test(input.key) || input.key.includes('..')) {
      throw new IntegrationError('BAD_KEY', `invalid object key ${JSON.stringify(input.key)}`);
    }
    this.#objects.set(input.key, { body: input.body.slice(), contentType: input.contentType });
    return { key: input.key, contentType: input.contentType, sizeBytes: input.body.byteLength };
  }

  async headObject(key: string): Promise<StoredObjectInfo | null> {
    const o = this.#objects.get(key);
    return o ? { key, contentType: o.contentType, sizeBytes: o.body.byteLength } : null;
  }

  async getObject(key: string) {
    const o = this.#objects.get(key);
    return o ? { body: o.body.slice(), contentType: o.contentType } : null;
  }

  async getSignedUrl(key: string, options: { expiresInSeconds?: number } = {}) {
    if (!this.#objects.has(key)) throw new IntegrationError('NOT_FOUND', `object ${key} not found`);
    const seconds = options.expiresInSeconds ?? DEFAULT_SIGNED_URL_SECONDS;
    if (!Number.isInteger(seconds) || seconds <= 0 || seconds > MAX_SIGNED_URL_SECONDS) {
      throw new IntegrationError(
        'BAD_EXPIRY',
        `signed URL lifetime must be 1..${MAX_SIGNED_URL_SECONDS} s`,
      );
    }
    const expiresAt = new Date(this.#clock().getTime() + seconds * 1000);
    const url = `https://storage.fake.test/${encodeURIComponent(key)}?expires=${expiresAt.getTime()}`;
    return { url, expiresAt };
  }

  async deleteObject(key: string): Promise<void> {
    this.#objects.delete(key);
  }

  // --- fake controls -------------------------------------------------------

  /** Resolves a fake signed URL the way a browser download would; null when expired. */
  readSignedUrl(url: string): Uint8Array | null {
    const parsed = /^https:\/\/storage\.fake\.test\/([^?]+)\?expires=(\d+)$/.exec(url);
    if (!parsed) return null;
    const [, encodedKey, expires] = parsed as unknown as [string, string, string];
    if (this.#clock().getTime() > Number(expires)) return null;
    return this.#objects.get(decodeURIComponent(encodedKey))?.body.slice() ?? null;
  }
}
