import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { createFetchText, parseRetryAfter } from '../src/services/http.ts';
import { captureLogger } from './helpers.ts';

const URL_UNDER_TEST = 'https://example.test/README.md';

function text(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', ...headers },
  });
}

/**
 * Never answers until aborted, like a server that accepted the connection and went silent.
 * The interval stands in for the open socket: AbortSignal.timeout() uses an unref'd timer,
 * so without something keeping the event loop alive the test process would simply exit.
 */
const hangUntilAborted: typeof fetch = (_input, init) =>
  new Promise((_resolve, reject) => {
    const socketStandIn = setInterval(() => {}, 1_000);
    init?.signal?.addEventListener('abort', () => {
      clearInterval(socketStandIn);
      reject(init.signal?.reason);
    });
  });

function requestUrl(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function connectionRefused(): TypeError {
  const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
  return new TypeError('fetch failed', { cause });
}

/** A fake fetch that plays back one scripted outcome per call. */
function scriptedFetch(...outcomes: (Response | Error)[]) {
  const calls: string[] = [];
  const fakeFetch: typeof fetch = (input) => {
    calls.push(requestUrl(input));
    const outcome = outcomes[calls.length - 1] ?? outcomes.at(-1);
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome!);
  };
  return { fakeFetch, calls };
}

function fetchTextWith(
  fakeFetch: typeof fetch,
  extra: { timeoutMs?: number; maxBytes?: number } = {},
) {
  const { logger, entries } = captureLogger();
  const fetchText = createFetchText({
    logger,
    fetch: fakeFetch,
    retry: { sleep: () => Promise.resolve(), random: () => 0 },
    ...extra,
  });
  return { fetchText, logs: entries };
}

const isCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

describe('createFetchText', () => {
  it('returns the body of a successful text response', async () => {
    const { fakeFetch } = scriptedFetch(text('# README'));
    assert.equal(await fetchTextWith(fakeFetch).fetchText(URL_UNDER_TEST), '# README');
  });

  it('retries a 503 and succeeds on the next attempt, logging the retry', async () => {
    const { fakeFetch, calls } = scriptedFetch(text('busy', 503), text('# README'));
    const { fetchText, logs } = fetchTextWith(fakeFetch);
    assert.equal(await fetchText(URL_UNDER_TEST), '# README');
    assert.equal(calls.length, 2);
    assert.equal(logs.find((e) => e.event === 'http.retry')?.['code'], 'UPSTREAM_HTTP_ERROR');
  });

  it('does not retry a 404', async () => {
    const { fakeFetch, calls } = scriptedFetch(text('nope', 404));
    await assert.rejects(fetchTextWith(fakeFetch).fetchText(URL_UNDER_TEST), (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'UPSTREAM_HTTP_ERROR');
      assert.equal(error.retryable, false);
      assert.match(error.message, /404/);
      return true;
    });
    assert.equal(calls.length, 1);
  });

  it('gives up after three attempts when GitHub keeps failing', async () => {
    const { fakeFetch, calls } = scriptedFetch(text('down', 502));
    await assert.rejects(
      fetchTextWith(fakeFetch).fetchText(URL_UNDER_TEST),
      isCode('UPSTREAM_HTTP_ERROR'),
    );
    assert.equal(calls.length, 3);
  });

  it('classifies a refused connection as UPSTREAM_UNAVAILABLE and retries it', async () => {
    const { fakeFetch, calls } = scriptedFetch(connectionRefused());
    await assert.rejects(fetchTextWith(fakeFetch).fetchText(URL_UNDER_TEST), (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'UPSTREAM_UNAVAILABLE');
      assert.equal(error.details['networkCode'], 'ECONNREFUSED');
      return true;
    });
    assert.equal(calls.length, 3);
  });

  it('classifies a hung request as UPSTREAM_TIMEOUT', async () => {
    const { fetchText } = fetchTextWith(hangUntilAborted, { timeoutMs: 20 });
    await assert.rejects(fetchText(URL_UNDER_TEST), isCode('UPSTREAM_TIMEOUT'));
  });

  it('rejects non-text content, empty bodies and oversized bodies without retrying', async () => {
    const html = new Response('<html>', { headers: { 'content-type': 'application/json' } });
    for (const response of [html, text('   '), text('x'.repeat(50))]) {
      const { fakeFetch, calls } = scriptedFetch(response);
      await assert.rejects(
        fetchTextWith(fakeFetch, { maxBytes: 10 }).fetchText(URL_UNDER_TEST),
        isCode('INVALID_RESPONSE'),
      );
      assert.equal(calls.length, 1);
    }
  });

  it('passes unrecognized errors (bugs) through unchanged and does not retry them', async () => {
    const bug = new RangeError('programming mistake');
    const { fakeFetch, calls } = scriptedFetch(bug);
    await assert.rejects(
      fetchTextWith(fakeFetch).fetchText(URL_UNDER_TEST),
      (error) => error === bug,
    );
    assert.equal(calls.length, 1);
  });
});

describe('parseRetryAfter', () => {
  it('reads delta-seconds and HTTP dates', () => {
    const now = Date.parse('2026-11-30T10:00:00Z');
    assert.equal(parseRetryAfter('120', now), 120_000);
    assert.equal(parseRetryAfter('Mon, 30 Nov 2026 10:00:30 GMT', now), 30_000);
    assert.equal(parseRetryAfter('soon', now), undefined);
    assert.equal(parseRetryAfter(null, now), undefined);
  });
});
