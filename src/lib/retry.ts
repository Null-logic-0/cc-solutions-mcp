import { setTimeout as delay } from 'node:timers/promises';

export interface RetryOptions {
  /** Total attempts, including the first. */
  attempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  shouldRetry: (error: unknown) => boolean;
  /**
   * A delay the failed operation asked for (e.g. HTTP Retry-After). Overrides backoff;
   * a request longer than maxDelayMs ends the retries instead.
   */
  requestedDelayMs?: (error: unknown) => number | undefined;
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<unknown>;
  random?: () => number;
}

export function backoffDelay(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
  return Math.round(random() * ceiling);
}

export async function withRetry<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const sleep = options.sleep ?? delay;
  for (let attempt = 1; ; attempt++) {
    try {
      return await operation(attempt);
    } catch (error) {
      if (attempt >= options.attempts || !options.shouldRetry(error)) throw error;
      const requested = options.requestedDelayMs?.(error);
      // Asked to wait longer than we're willing to? Fail now with that information,
      // rather than retrying early (which would just be refused again).
      if (requested !== undefined && requested > options.maxDelayMs) throw error;
      const delayMs = Math.min(
        options.maxDelayMs,
        requested ?? backoffDelay(attempt, options.baseDelayMs, options.maxDelayMs, options.random),
      );
      options.onRetry?.({ attempt, delayMs, error });
      await sleep(delayMs);
    }
  }
}
