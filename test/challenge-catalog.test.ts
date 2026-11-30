import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { createChallengeCatalog } from '../src/services/challenge-catalog.ts';
import { captureLogger } from './helpers.ts';

const README = '- [Build your own wc Tool](Solutions/challenge-wc.md)';
const outage = new AppError('UPSTREAM_UNAVAILABLE', 'GitHub is down', { retryable: true });

/** fetchText that plays back one scripted outcome per call. */
function scripted(...outcomes: (string | Error)[]) {
  let call = 0;
  return () => {
    const outcome = outcomes[call++] ?? outcomes.at(-1)!;
    return outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome);
  };
}

describe('createChallengeCatalog', () => {
  it('reports an unreadable README as UNEXPECTED_FORMAT', async () => {
    const { logger } = captureLogger();
    const catalog = createChallengeCatalog({ fetchText: scripted('# Totally new layout'), logger });
    await assert.rejects(catalog.load(), (error) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.code, 'UNEXPECTED_FORMAT');
      assert.equal(error.details['preview'], '# Totally new layout');
      return true;
    });
  });

  it('serves the last good copy, marked stale, when GitHub fails later', async () => {
    const { logger, entries } = captureLogger();
    const times = [new Date('2026-11-30T10:00:00Z')];
    const catalog = createChallengeCatalog({
      fetchText: scripted(README, outage),
      logger,
      now: () => times[0]!,
    });

    const fresh = await catalog.load();
    const stale = await catalog.load();

    assert.equal(fresh.stale, false);
    assert.equal(stale.stale, true);
    assert.deepEqual(stale.challenges, fresh.challenges);
    assert.deepEqual(stale.fetchedAt, times[0]);
    assert.ok(
      entries.some(
        (e) => e.event === 'catalog.serving_stale' && e['code'] === 'UPSTREAM_UNAVAILABLE',
      ),
    );
  });

  it('fails when there is no earlier copy to fall back on', async () => {
    const { logger } = captureLogger();
    const catalog = createChallengeCatalog({ fetchText: scripted(outage), logger });
    await assert.rejects(catalog.load(), (error) => error === outage);
  });

  it('does not hide bugs behind stale data', async () => {
    const { logger } = captureLogger();
    const bug = new TypeError('undefined is not a function');
    const catalog = createChallengeCatalog({ fetchText: scripted(README, bug), logger });
    await catalog.load();
    await assert.rejects(catalog.load(), (error) => error === bug);
  });

  it('adds pages that exist in the repository but are missing from the README', async () => {
    const { logger } = captureLogger();
    const catalog = createChallengeCatalog({
      fetchText: scripted(README),
      logger,
      listSolutionPages: () =>
        Promise.resolve(['Solutions/challenge-wc.md', 'Solutions/challenge-echo-server.md']),
    });
    const { challenges } = await catalog.load();
    assert.deepEqual(
      challenges.map((c) => c.title),
      ['Build your own wc Tool', 'Build your own Echo Server'],
    );
    assert.equal(
      challenges[1]?.rawUrl,
      'https://raw.githubusercontent.com/CodingChallengesFYI/SharedSolutions/main/Solutions/challenge-echo-server.md',
    );
  });

  it('keeps working from the README alone when the page listing fails', async () => {
    const { logger, entries } = captureLogger();
    const catalog = createChallengeCatalog({
      fetchText: scripted(README),
      logger,
      listSolutionPages: () =>
        Promise.reject(new AppError('UPSTREAM_HTTP_ERROR', 'rate limited', { retryable: false })),
    });
    const { challenges, stale } = await catalog.load();
    assert.equal(challenges.length, 1);
    assert.equal(stale, false);
    assert.ok(entries.some((e) => e.event === 'catalog.page_listing_unavailable'));
  });
});
