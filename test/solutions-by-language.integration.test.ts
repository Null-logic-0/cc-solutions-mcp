import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { README_URL, RAW_BASE_URL } from '../src/services/shared-solutions.ts';
import { outputSchema, TOOL_NAME } from '../src/tools/solutions-by-language.ts';
import { connectTestClient } from './helpers.ts';

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const pages: Record<string, string> = {
  [README_URL]: await fixture('shared-solutions-readme.md'),
  [new URL('Solutions/challenge-redis.md', RAW_BASE_URL).href]: await fixture('solutions-redis.md'),
  [new URL('Solutions/challenge-wc.md', RAW_BASE_URL).href]: await fixture('solutions-wc.md'),
};

/** Serves fixtures by URL, like a tiny fake GitHub. Unknown URLs fail like a 404 would. */
function fakeGitHub(overrides: Record<string, string> = {}) {
  const served = { ...pages, ...overrides };
  const requested: string[] = [];
  const fetchText = (url: string) => {
    requested.push(url);
    const body = served[url];
    return body === undefined
      ? Promise.reject(new AppError('UPSTREAM_HTTP_ERROR', `404 for ${url}`, { retryable: false }))
      : Promise.resolve(body);
  };
  return { fetchText, requested };
}

async function call(args: { challenge: string; language: string }, github = fakeGitHub()) {
  const { client, logs } = await connectTestClient(github.fetchText);
  const result = await client.callTool({ name: TOOL_NAME, arguments: args });
  return { result, logs };
}

const parsed = (result: { structuredContent?: unknown }) =>
  outputSchema.parse(result.structuredContent);

describe(`${TOOL_NAME} over MCP`, () => {
  it('returns only solutions in the requested language', async () => {
    const { result } = await call({ challenge: 'redis server', language: 'Go' });
    const output = parsed(result);
    assert.equal(output.status, 'found');
    assert.equal(output.challenge?.title, 'Build your own Redis Server');
    assert.equal(output.totalSolutions, 14);
    assert.ok(output.solutions.every((s) => s.language === 'Go'));
  });

  it('accepts aliases and never confuses Java with JavaScript', async () => {
    const golang = parsed((await call({ challenge: 'redis server', language: 'golang' })).result);
    assert.equal(golang.totalSolutions, 14);
    assert.equal(golang.language, 'Go');

    const java = parsed((await call({ challenge: 'redis server', language: 'java' })).result);
    assert.equal(java.totalSolutions, 3);
    assert.ok(java.solutions.every((s) => s.language === 'Java'));
  });

  it('counts runtime spellings like "Node.js" as JavaScript', async () => {
    const output = parsed((await call({ challenge: 'wc', language: 'JavaScript' })).result);
    assert.equal(output.totalSolutions, 9);
  });

  it('lists the available languages when none match', async () => {
    const { result } = await call({ challenge: 'redis server', language: 'Kotlin' });
    const output = parsed(result);
    assert.equal(output.status, 'found');
    assert.equal(output.totalSolutions, 0);
    assert.deepEqual(output.availableLanguages, [
      'C',
      'C#',
      'C++',
      'Go',
      'Java',
      'JavaScript',
      'Python',
      'Rust',
      'TypeScript',
      'Zig',
    ]);
  });

  it('asks for clarification when the challenge name is ambiguous, without fetching a page', async () => {
    const github = fakeGitHub();
    const { result } = await call({ challenge: 'redis', language: 'Go' }, github);
    const output = parsed(result);
    assert.equal(output.status, 'ambiguous_challenge');
    assert.deepEqual(output.candidates, [
      'Build your own Redis Cli',
      'Build your own Redis Server',
    ]);
    assert.deepEqual(github.requested, [README_URL]);
  });

  it('reports an unknown challenge as a successful "not found"', async () => {
    const { result } = await call({ challenge: 'xyz123', language: 'Go' });
    assert.equal(result.isError, undefined);
    assert.equal(parsed(result).status, 'challenge_not_found');
  });

  it('rejects a request for several languages at once', async () => {
    const { result } = await call({ challenge: 'redis server', language: 'Java/Ruby' });
    assert.equal(result.isError, true);
  });

  it('caps long answers and reports the total', async () => {
    const rows = Array.from(
      { length: 60 },
      (_, i) => `| ${i} | [s${i}](https://example.com/${i}) | Go | a |`,
    );
    const bigPage = ['| No. | Solution | Language | Author |', '|---|---|---|---|', ...rows].join(
      '\n',
    );
    const github = fakeGitHub({
      [new URL('Solutions/challenge-wc.md', RAW_BASE_URL).href]: bigPage,
    });
    const output = parsed((await call({ challenge: 'wc', language: 'Go' }, github)).result);
    assert.equal(output.totalSolutions, 60);
    assert.equal(output.solutions.length, 50);
  });

  it('turns a page without a table into a clear UNEXPECTED_FORMAT error', async () => {
    const github = fakeGitHub({
      [new URL('Solutions/challenge-wc.md', RAW_BASE_URL).href]: '# Moved somewhere else',
    });
    const { result, logs } = await call({ challenge: 'wc', language: 'Go' }, github);
    assert.equal(result.isError, true);
    assert.ok(logs.some((e) => e.event === 'tool.failed' && e['code'] === 'UNEXPECTED_FORMAT'));
  });
});
