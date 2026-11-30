import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { authenticate } from '../src/http/auth.ts';
import { createRateLimiter } from '../src/http/rate-limit.ts';

describe('authenticate', () => {
  const expected = 'secret-token-0123456789abcdef012345';

  it('accepts the exact token in a Bearer header', () => {
    assert.equal(authenticate(`Bearer ${expected}`, expected)?.token, expected);
    assert.equal(authenticate(`bearer ${expected}`, expected)?.clientId, 'static-token');
  });

  it('rejects missing, malformed and wrong credentials', () => {
    for (const header of [
      undefined,
      '',
      expected,
      `Basic ${expected}`,
      'Bearer ',
      `Bearer ${expected}x`,
    ]) {
      assert.equal(authenticate(header, expected), undefined, String(header));
    }
  });
});

describe('createRateLimiter', () => {
  it('allows a burst up to the limit, then refills over time', () => {
    const clock = { now: 0 };
    const limiter = createRateLimiter({ perMinute: 3, now: () => clock.now });
    const results = [1, 2, 3, 4].map(() => limiter.take('a').allowed);
    assert.deepEqual(results, [true, true, true, false]);
    const denied = limiter.take('a');
    assert.ok(!denied.allowed && denied.retryAfterMs === 20_000);
    clock.now = 20_000; // one token refilled (3 per minute = 1 per 20 s)
    assert.equal(limiter.take('a').allowed, true);
    assert.equal(limiter.take('a').allowed, false);
  });

  it('keeps a separate bucket per client', () => {
    const limiter = createRateLimiter({ perMinute: 1, now: () => 0 });
    assert.equal(limiter.take('a').allowed, true);
    assert.equal(limiter.take('a').allowed, false);
    assert.equal(limiter.take('b').allowed, true);
  });

  it('forgets the least recently seen client when it reaches maxKeys', () => {
    const limiter = createRateLimiter({ perMinute: 1, maxKeys: 2, now: () => 0 });
    limiter.take('a');
    limiter.take('b');
    limiter.take('c'); // evicts "a"
    assert.equal(limiter.take('a').allowed, true); // a fresh bucket
  });
});
