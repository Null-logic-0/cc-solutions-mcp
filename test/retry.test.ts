import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { backoffDelay, withRetry } from '../src/lib/retry.ts';

/** Makes the "random" jitter always pick the ceiling, so delays are predictable. */
const alwaysMax = () => 1;

const noSleep = (sleeps: number[]) => (ms: number) => {
  sleeps.push(ms);
  return Promise.resolve();
};

describe('backoffDelay', () => {
  it('doubles the ceiling each attempt, capped at the maximum', () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((attempt) => backoffDelay(attempt, 100, 1000, alwaysMax)),
      [100, 200, 400, 800, 1000],
    );
  });

  it('picks a random point below the ceiling (full jitter)', () => {
    assert.equal(
      backoffDelay(3, 100, 1000, () => 0.5),
      200,
    );
  });
});

describe('withRetry', () => {
  const base = { attempts: 3, baseDelayMs: 100, maxDelayMs: 1000, random: () => 1 };

  it('retries retryable failures, then succeeds', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    const result = await withRetry(
      () => (++calls < 3 ? Promise.reject(new Error('flaky')) : Promise.resolve('ok')),
      { ...base, shouldRetry: () => true, sleep: noSleep(sleeps) },
    );
    assert.equal(result, 'ok');
    assert.equal(calls, 3);
    assert.deepEqual(sleeps, [100, 200]);
  });

  it('gives up after the last attempt and rethrows the final error', async () => {
    let calls = 0;
    await assert.rejects(
      withRetry(() => Promise.reject(new Error(`failure ${++calls}`)), {
        ...base,
        shouldRetry: () => true,
        sleep: noSleep([]),
      }),
      { message: 'failure 3' },
    );
  });

  it('does not retry errors that shouldRetry rejects', async () => {
    let calls = 0;
    await assert.rejects(
      withRetry(
        () => {
          calls++;
          return Promise.reject(new Error('permanent'));
        },
        { ...base, shouldRetry: () => false, sleep: noSleep([]) },
      ),
    );
    assert.equal(calls, 1);
  });

  it('waits exactly as long as the operation asks, when that fits the budget', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await withRetry(() => (++calls < 2 ? Promise.reject(new Error('x')) : Promise.resolve()), {
      ...base,
      shouldRetry: () => true,
      requestedDelayMs: () => 300,
      sleep: noSleep(sleeps),
    });
    assert.deepEqual(sleeps, [300]);
  });

  it('stops retrying when asked to wait longer than the maximum delay', async () => {
    const sleeps: number[] = [];
    let calls = 0;
    await assert.rejects(
      withRetry(
        () => {
          calls++;
          return Promise.reject(new Error('rate limited'));
        },
        {
          ...base,
          shouldRetry: () => true,
          requestedDelayMs: () => 60_000,
          sleep: noSleep(sleeps),
        },
      ),
    );
    assert.equal(calls, 1);
    assert.deepEqual(sleeps, []);
  });
});
