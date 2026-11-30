import type { Logger } from '../lib/logger.ts';
import type { ConditionalFetch, FetchText, RequestOptions } from './http.ts';

export interface HttpCacheOptions {
  fetch: ConditionalFetch;
  logger: Logger;
  /** Used when the server sends no Cache-Control max-age. */
  defaultTtlMs?: number;
  /** Upper bound on entries; the least recently used one is evicted first. */
  maxEntries?: number;
  /** Injectable clock for tests. */
  now?: () => number;
}

interface Entry {
  body: string;
  etag: string | undefined;
  expiresAt: number;
}

/**
 * An in-memory HTTP cache in front of a ConditionalFetch:
 * - fresh entries (within max-age) are served without any network call;
 * - expired entries with an ETag are revalidated: a 304 reuses the body, a 200 replaces it;
 * - concurrent requests for the same URL share one network call ("single flight");
 * - failures are never cached, so the next call tries the network again.
 * Entries are keyed by URL alone, so callers must send the same headers for the same URL.
 */
export function createCachedFetchText({
  fetch,
  logger,
  defaultTtlMs = 60_000,
  maxEntries = 200,
  now = Date.now,
}: HttpCacheOptions): FetchText {
  const entries = new Map<string, Entry>();
  const inFlight = new Map<string, Promise<string>>();

  /** Map keeps insertion order, so delete-then-set moves a key to the "most recent" end. */
  function remember(url: string, entry: Entry): void {
    entries.delete(url);
    entries.set(url, entry);
    if (entries.size > maxEntries) {
      const leastRecent = entries.keys().next().value;
      if (leastRecent !== undefined) entries.delete(leastRecent);
    }
  }

  async function load(url: string, options: RequestOptions): Promise<string> {
    const cached = entries.get(url);
    if (cached && now() < cached.expiresAt) {
      logger.debug('cache.hit', { url });
      remember(url, cached);
      return cached.body;
    }

    const response = await fetch(url, { ...options, ...(cached?.etag && { etag: cached.etag }) });
    const expiresAt = now() + (response.maxAgeMs ?? defaultTtlMs);

    if (response.kind === 'not-modified' && cached) {
      logger.debug('cache.revalidated', { url });
      remember(url, { ...cached, expiresAt });
      return cached.body;
    }
    if (response.kind === 'not-modified') {
      throw new Error(`Got 304 for ${url} without a cached copy`);
    }

    logger.debug('cache.miss', { url, cachedFor: expiresAt - now() });
    remember(url, { body: response.body, etag: response.etag, expiresAt });
    return response.body;
  }

  return (url, options = {}) => {
    const pending = inFlight.get(url);
    if (pending) return pending;
    const request = load(url, options).finally(() => inFlight.delete(url));
    inFlight.set(url, request);
    return request;
  };
}
