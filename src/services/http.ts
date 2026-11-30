import { AppError, isAppError } from '../lib/errors.ts';
import type { Logger } from '../lib/logger.ts';
import { withRetry, type RetryOptions } from '../lib/retry.ts';

export interface RequestOptions {
  /** Extra request headers, e.g. Accept or Authorization for the GitHub API. */
  headers?: Record<string, string>;
}

export type FetchText = (url: string, options?: RequestOptions) => Promise<string>;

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

/** GitHub signals rate limiting with x-ratelimit-remaining: 0 and an epoch-seconds reset time. */
function rateLimitResetMs(response: Response, now = Date.now()): number | undefined {
  if (response.headers.get('x-ratelimit-remaining') !== '0') return undefined;
  const resetSeconds = Number(response.headers.get('x-ratelimit-reset'));
  return Number.isFinite(resetSeconds) ? Math.max(0, resetSeconds * 1000 - now) : undefined;
}

function httpError(response: Response, url: string): AppError {
  const { status } = response;
  const rateLimitWaitMs = rateLimitResetMs(response);
  const rateLimited = status === 429 || (status === 403 && rateLimitWaitMs !== undefined);
  const retryable = RETRYABLE_STATUS.has(status) || rateLimited;
  const retryAfterMs = parseRetryAfter(response.headers.get('retry-after')) ?? rateLimitWaitMs;

  let message: string;
  if (rateLimited) {
    const wait =
      retryAfterMs === undefined ? 'a few minutes' : `${Math.ceil(retryAfterMs / 60_000)} min`;
    message = `GitHub is rate-limiting requests (HTTP ${status}). Try again in ${wait}.`;
  } else if (status === 401) {
    message = 'GitHub rejected the access token (HTTP 401). Check GITHUB_TOKEN.';
  } else if (status === 403) {
    message = 'GitHub refused the request (HTTP 403).';
  } else if (status === 404) {
    message =
      'GitHub returned 404 Not Found. The Shared Solutions repository may have moved or been renamed.';
  } else {
    message = `GitHub returned HTTP ${status}${retryable ? '; this is usually temporary, try again shortly.' : '.'}`;
  }
  return new AppError('UPSTREAM_HTTP_ERROR', message, {
    retryable,
    retryAfterMs,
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

/** A successful download, with the validators a cache needs. */
export interface FreshResponse {
  kind: 'fresh';
  body: string;
  etag: string | undefined;
  /** From Cache-Control: how long the server says this body may be reused. */
  maxAgeMs: number | undefined;
}

/** The server confirmed (HTTP 304) that the copy matching our ETag is still current. */
export interface NotModifiedResponse {
  kind: 'not-modified';
  maxAgeMs: number | undefined;
}

export type ConditionalFetch = (
  url: string,
  options?: RequestOptions & { etag?: string },
) => Promise<FreshResponse | NotModifiedResponse>;

/** Text formats we accept: text/* and JSON (including vendor types like application/vnd.github+json). */
const TEXTUAL_CONTENT_TYPE = /^(text\/|application\/([\w.-]+\+)?json\b)/i;

/** Reads `max-age` from Cache-Control. `no-store` and `no-cache` mean "don't reuse without asking". */
export function parseMaxAge(cacheControl: string | null): number | undefined {
  if (cacheControl === null) return undefined;
  const directives = cacheControl
    .toLowerCase()
    .split(',')
    .map((d) => d.trim());
  if (directives.includes('no-store') || directives.includes('no-cache')) return 0;
  const maxAge = directives.find((d) => d.startsWith('max-age='));
  const seconds = Number(maxAge?.slice('max-age='.length));
  return maxAge !== undefined && Number.isFinite(seconds) && seconds >= 0
    ? seconds * 1000
    : undefined;
}

/**
 * GETs a text resource with classification, validation and retries. Given an ETag it makes a
 * conditional request (If-None-Match), and a 304 answer costs no body download at all.
 */
export function createConditionalFetch({
  logger,
  fetch: fetchImpl = fetch,
  timeoutMs = 5_000,
  maxBytes = 1_000_000,
  retry = {},
}: FetchTextOptions): ConditionalFetch {
  async function fetchOnce(
    url: string,
    etag: string | undefined,
    extraHeaders: Record<string, string>,
  ): Promise<FreshResponse | NotModifiedResponse> {
    const signal = AbortSignal.timeout(timeoutMs);
    try {
      const headers: Record<string, string> = { 'User-Agent': 'cc-solutions-mcp', ...extraHeaders };
      if (etag !== undefined) headers['If-None-Match'] = etag;
      const response = await fetchImpl(url, { headers, signal });
      const maxAgeMs = parseMaxAge(response.headers.get('cache-control'));

      // 304 is not "ok" (ok means 200-299), so it must be handled before the error check.
      if (response.status === 304 && etag !== undefined) {
        await discardBody(response);
        return { kind: 'not-modified', maxAgeMs };
      }

      if (!response.ok) {
        await discardBody(response);
        throw httpError(response, url);
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (!TEXTUAL_CONTENT_TYPE.test(contentType)) {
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
      return { kind: 'fresh', body, etag: response.headers.get('etag') ?? undefined, maxAgeMs };
    } catch (error) {
      if (isAppError(error)) throw error;
      throw classifyFetchFailure(error, url, timeoutMs) ?? error;
    }
  }

  return (url, options = {}) =>
    withRetry(() => fetchOnce(url, options.etag, options.headers ?? {}), {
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

/** Plain, uncached text fetching: always downloads. */
export function createFetchText(fetchOptions: FetchTextOptions): FetchText {
  const conditionalFetch = createConditionalFetch(fetchOptions);
  return async (url, options) => {
    const response = await conditionalFetch(url, options);
    if (response.kind === 'not-modified') throw new Error(`Unexpected 304 for ${url}`);
    return response.body;
  };
}
