/**
 * Fixed-window rate limiter kept in process memory (Phase 1 runs one
 * process). Keys are e.g. `ip:203.0.113.5` or `email:x@y`. With Postgres
 * (Stage 6) the counters can move to a table if several instances run.
 */
export class RateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #hits = new Map<string, { start: number; count: number }>();

  constructor(limit: number, windowMs: number) {
    this.#limit = limit;
    this.#windowMs = windowMs;
  }

  hit(key: string, now: Date): { allowed: boolean; retryAfterSeconds: number } {
    const t = now.getTime();
    const entry = this.#hits.get(key);
    if (!entry || t - entry.start >= this.#windowMs) {
      this.#hits.set(key, { start: t, count: 1 });
      if (this.#hits.size > 50_000) this.#prune(t);
      return { allowed: true, retryAfterSeconds: 0 };
    }
    entry.count++;
    const retryAfterSeconds = Math.ceil((entry.start + this.#windowMs - t) / 1000);
    return { allowed: entry.count <= this.#limit, retryAfterSeconds };
  }

  #prune(now: number) {
    for (const [k, v] of this.#hits) if (now - v.start >= this.#windowMs) this.#hits.delete(k);
  }
}
