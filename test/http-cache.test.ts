import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { createCachedFetchText } from '../src/services/http-cache.ts';
import type { ConditionalFetch, FreshResponse, NotModifiedResponse } from '../src/services/http.ts';
import { captureLogger } from './helpers.ts';

type Outcome = FreshResponse | NotModifiedResponse | Error;

const fresh = (body: string, etag?: string, maxAgeMs?: number): FreshResponse => ({
  kind: 'fresh',
  body,
  etag,
  maxAgeMs,
});
const notModified = (maxAgeMs?: number): NotModifiedResponse => ({
  kind: 'not-modified',
  maxAgeMs,
});

/** A fake network: plays back outcomes in order and records each request's ETag. */
function fakeNetwork(...outcomes: Outcome[]) {
  const requests: { url: string; etag: string | undefined }[] = [];
  const fetch: ConditionalFetch = (url, options = {}) => {
    requests.push({ url, etag: options.etag });
    const outcome = outcomes[requests.length - 1];
    if (outcome === undefined) return Promise.reject(new Error('unexpected extra request'));
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
  };
  return { fetch, requests };
}

function cacheWith(network: ReturnType<typeof fakeNetwork>, options = {}) {
  const clock = { now: 0 };
  const { logger, entries } = captureLogger();
  const fetchText = createCachedFetchText({
    fetch: network.fetch,
    logger,
    now: () => clock.now,
    ...options,
  });
  return { fetchText, clock, logs: entries };
}

const URL_A = 'https://example.test/a.md';

describe('createCachedFetchText', () => {
  it('serves repeat requests from memory while the entry is fresh', async () => {
    const network = fakeNetwork(fresh('A', '"v1"', 300_000));
    const { fetchText, clock } = cacheWith(network);
    assert.equal(await fetchText(URL_A), 'A');
    clock.now = 299_999;
    assert.equal(await fetchText(URL_A), 'A');
    assert.equal(network.requests.length, 1);
  });

  it('revalidates an expired entry with its ETag and reuses the body on 304', async () => {
    const network = fakeNetwork(fresh('A', '"v1"', 1_000), notModified(1_000));
    const { fetchText, clock, logs } = cacheWith(network);
    await fetchText(URL_A);
    clock.now = 1_000;
    assert.equal(await fetchText(URL_A), 'A');
    assert.deepEqual(network.requests[1], { url: URL_A, etag: '"v1"' });
    assert.ok(logs.some((e) => e.event === 'cache.revalidated'));

    clock.now = 1_500; // the 304 renewed freshness, so no third request
    await fetchText(URL_A);
    assert.equal(network.requests.length, 2);
  });

  it('replaces the body when the server sends a new version', async () => {
    const network = fakeNetwork(fresh('old', '"v1"', 1_000), fresh('new', '"v2"', 1_000));
    const { fetchText, clock } = cacheWith(network);
    await fetchText(URL_A);
    clock.now = 2_000;
    assert.equal(await fetchText(URL_A), 'new');
  });

  it('uses the default TTL when the server sends no max-age', async () => {
    const network = fakeNetwork(fresh('A'), fresh('A'));
    const { fetchText, clock } = cacheWith(network, { defaultTtlMs: 5_000 });
    await fetchText(URL_A);
    clock.now = 4_999;
    await fetchText(URL_A);
    clock.now = 5_000;
    await fetchText(URL_A);
    assert.deepEqual(
      network.requests.map((r) => r.etag),
      [undefined, undefined],
    );
  });

  it('shares one network call between concurrent requests for the same URL', async () => {
    const network = fakeNetwork(fresh('A', undefined, 1_000));
    const { fetchText } = cacheWith(network);
    const results = await Promise.all([fetchText(URL_A), fetchText(URL_A), fetchText(URL_A)]);
    assert.deepEqual(results, ['A', 'A', 'A']);
    assert.equal(network.requests.length, 1);
  });

  it('does not cache failures', async () => {
    const outage = new AppError('UPSTREAM_UNAVAILABLE', 'down', { retryable: true });
    const network = fakeNetwork(outage, fresh('A'));
    const { fetchText } = cacheWith(network);
    await assert.rejects(fetchText(URL_A), (error) => error === outage);
    assert.equal(await fetchText(URL_A), 'A');
  });

  it('evicts the least recently used entry when full', async () => {
    const network = fakeNetwork(fresh('1'), fresh('2'), fresh('3'), fresh('1 again'));
    const { fetchText } = cacheWith(network, { maxEntries: 2, defaultTtlMs: 60_000 });
    await fetchText('https://x.test/1');
    await fetchText('https://x.test/2');
    await fetchText('https://x.test/1'); // touch 1: now 2 is the least recent
    await fetchText('https://x.test/3'); // evicts 2
    await fetchText('https://x.test/1'); // still cached
    assert.deepEqual(
      network.requests.map((r) => r.url),
      ['https://x.test/1', 'https://x.test/2', 'https://x.test/3'],
    );
  });
});
