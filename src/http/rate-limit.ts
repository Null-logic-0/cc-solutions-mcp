export type RateLimitDecision =
  { allowed: true; remaining: number } | { allowed: false; retryAfterMs: number };

export interface RateLimiter {
  take(key: string): RateLimitDecision;
}

export interface RateLimiterOptions {
  /** Requests allowed per minute; also the burst size. */
  perMinute: number;
  /** Bounds memory: the least recently seen clients are forgotten first. */
  maxKeys?: number;
  now?: () => number;
}

/**
 * Token bucket per key. Each bucket holds up to `perMinute` tokens and refills continuously;
 * a request spends one token. Bursts are allowed up to the bucket size, and the long-run
 * rate can never exceed `perMinute`.
 */
export function createRateLimiter({
  perMinute,
  maxKeys = 10_000,
  now = Date.now,
}: RateLimiterOptions): RateLimiter {
  const refillPerMs = perMinute / 60_000;
  const buckets = new Map<string, { tokens: number; updatedAt: number }>();

  function store(key: string, tokens: number, updatedAt: number): void {
    buckets.delete(key); // re-insert to mark as most recently seen
    buckets.set(key, { tokens, updatedAt });
    if (buckets.size > maxKeys) {
      const oldest = buckets.keys().next().value;
      if (oldest !== undefined) buckets.delete(oldest);
    }
  }

  return {
    take(key) {
      const t = now();
      const bucket = buckets.get(key);
      const tokens = bucket
        ? Math.min(perMinute, bucket.tokens + (t - bucket.updatedAt) * refillPerMs)
        : perMinute;
      if (tokens >= 1) {
        store(key, tokens - 1, t);
        return { allowed: true, remaining: Math.floor(tokens - 1) };
      }
      store(key, tokens, t);
      return { allowed: false, retryAfterMs: Math.ceil((1 - tokens) / refillPerMs) };
    },
  };
}
