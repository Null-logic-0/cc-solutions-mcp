import { AppError, isAppError } from '../lib/errors.ts';
import type { Logger } from '../lib/logger.ts';
import { withRetry, type RetryOptions } from '../lib/retry.ts';

export type FetchText = (url: string) => Promise<string>;

export interface FetchTextOptions {
  logger: Logger;
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxBytes?: number;
  retry?: Partial<
    Pick<RetryOptions, 'attempts' | 'baseDelayMs' | 'maxDelayMs' | 'sleep' | 'random'>
  >;
}

const RETRYABLE_STATUS = new Set([408, 429, 500, 502, 503, 504]);

export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (value === null) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

function networkCode(error: Error): string | undefined {
  const cause: unknown = error.cause;
  if (typeof cause !== 'object' || cause === null) return undefined;
  if ('code' in cause && typeof cause.code === 'string') return cause.code;
  if ('errors' in cause && Array.isArray(cause.errors)) {
    const first: unknown = cause.errors[0];
    if (
      typeof first === 'object' &&
      first !== null &&
      'code' in first &&
      typeof first.code === 'string'
    ) {
      return first.code;
    }
  }
  return undefined;
}

function classifyFetchFailure(
  error: unknown,
  url: string,
  timeoutMs: number,
): AppError | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.name === 'TimeoutError') {
    return new AppError(
      'UPSTREAM_TIMEOUT',
      `GitHub did not respond within ${timeoutMs / 1000}s. It may be slow or unreachable; try again shortly.`,
      { retryable: true, details: { url, timeoutMs }, cause: error },
    );
  }
  if (error instanceof TypeError && error.message === 'fetch failed') {
    const code = networkCode(error);
    return new AppError(
      'UPSTREAM_UNAVAILABLE',
      `Could not connect to GitHub${code ? ` (${code})` : ''}. Check the network connection; this is usually temporary.`,
      { retryable: true, details: { url, networkCode: code }, cause: error },
    );
  }
  return undefined;
}

async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Nothing useful to do: the connection is being dropped anyway.
  }
}

function httpError(response: Response, url: string): AppError {
  const { status } = response;
  const retryable = RETRYABLE_STATUS.has(status);
  const message =
    status === 404
      ? `GitHub returned 404 Not Found for the Shared Solutions index. The repository may have moved or been renamed.`
      : status === 403 || status === 429
        ? `GitHub is rate-limiting requests (HTTP ${status}). Try again in a few minutes.`
        : `GitHub returned HTTP ${status}${retryable ? '; this is usually temporary, try again shortly.' : '.'}`;
  return new AppError('UPSTREAM_HTTP_ERROR', message, {
    retryable,
    retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
    details: { url, status },
  });
}

function invalidResponse(reason: string, details: Record<string, unknown>): AppError {
  return new AppError(
    'INVALID_RESPONSE',
    `GitHub sent a response the server could not use (${reason}).`,
    { retryable: false, details },
  );
}

export function createFetchText({
  logger,
  fetch: fetchImpl = fetch,
  timeoutMs = 5_000,
  maxBytes = 1_000_000,
  retry = {},
}: FetchTextOptions): FetchText {
  async function fetchOnce(url: string): Promise<string> {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const response = await fetchImpl(url, {
        headers: { 'User-Agent': 'cc-solutions-mcp' },
        signal,
      });

      if (!response.ok) {
        await discardBody(response);
        throw httpError(response, url);
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.startsWith('text/')) {
        await discardBody(response);
        throw invalidResponse(`unexpected content type "${contentType || 'none'}"`, {
          url,
          contentType,
        });
      }

      const declaredLength = Number(response.headers.get('content-length') ?? 0);
      if (declaredLength > maxBytes) {
        await discardBody(response);
        throw invalidResponse('response too large', { url, declaredLength, maxBytes });
      }

      const body = await response.text();
      if (Buffer.byteLength(body) > maxBytes) {
        throw invalidResponse('response too large', {
          url,
          bytes: Buffer.byteLength(body),
          maxBytes,
        });
      }
      if (body.trim() === '') throw invalidResponse('empty body', { url });
      return body;
    } catch (error) {
      if (isAppError(error)) throw error;
      throw classifyFetchFailure(error, url, timeoutMs) ?? error;
    }
  }

  return (url) =>
    withRetry(() => fetchOnce(url), {
      attempts: retry.attempts ?? 3,
      baseDelayMs: retry.baseDelayMs ?? 250,
      maxDelayMs: retry.maxDelayMs ?? 2_000,
      sleep: retry.sleep,
      random: retry.random,
      shouldRetry: (error) => isAppError(error) && error.retryable,
      requestedDelayMs: (error) => (isAppError(error) ? error.retryAfterMs : undefined),
      onRetry: ({ attempt, delayMs, error }) =>
        logger.warn('http.retry', {
          url,
          attempt,
          delayMs,
          code: isAppError(error) ? error.code : undefined,
        }),
    });
}
