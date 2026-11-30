// Contract tests against the real GitHub. Not part of `npm test` (they need the network and
// can change with upstream data); run with `npm run test:live`, e.g. nightly in CI, to catch
// format changes before users do.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseChallengeIndex } from '../../src/services/challenge-index.ts';
import { listSolutionPages } from '../../src/services/github-api.ts';
import { createConditionalFetch, createFetchText } from '../../src/services/http.ts';
import { README_URL, RAW_BASE_URL } from '../../src/services/shared-solutions.ts';
import { parseSolutionTable } from '../../src/services/solution-table.ts';
import { createLogger } from '../../src/lib/logger.ts';

const logger = createLogger({ level: 'warn' });
const fetchText = createFetchText({ logger });

describe('live GitHub contract', () => {
  it('README still lists challenges in the format the parser expects', async () => {
    const challenges = parseChallengeIndex(await fetchText(README_URL));
    assert.ok(challenges.length >= 50, `only ${challenges.length} challenges parsed`);
  });

  it('a solutions page still has a parseable table', async () => {
    const page = await fetchText(new URL('Solutions/challenge-redis.md', RAW_BASE_URL).href);
    const table = parseSolutionTable(page);
    assert.ok(table, 'no solutions table found');
    assert.ok(table.solutions.length >= 10);
    assert.equal(table.skippedRows, 0);
  });

  it('raw GitHub still supports conditional requests (ETag + 304)', async () => {
    const conditionalFetch = createConditionalFetch({ logger });
    const first = await conditionalFetch(README_URL);
    assert.equal(first.kind, 'fresh');
    assert.ok(first.kind === 'fresh' && first.etag, 'no ETag returned');
    const second = await conditionalFetch(README_URL, { etag: first.etag });
    assert.equal(second.kind, 'not-modified');
  });

  it('the contents API still lists the Solutions folder', async () => {
    const pages = await listSolutionPages(fetchText, process.env.GITHUB_TOKEN);
    assert.ok(pages.length >= 50, `only ${pages.length} pages listed`);
  });
});
