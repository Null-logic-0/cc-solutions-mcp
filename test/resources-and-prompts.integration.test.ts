import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { INDEX_URI } from '../src/resources/challenges.ts';
import { README_URL, RAW_BASE_URL } from '../src/services/shared-solutions.ts';
import { connectTestClient } from './helpers.ts';

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const pages: Record<string, string> = {
  [README_URL]: await fixture('shared-solutions-readme.md'),
  [new URL('Solutions/challenge-redis.md', RAW_BASE_URL).href]: await fixture('solutions-redis.md'),
};
const fakeGitHub = (url: string) => {
  const body = pages[url];
  return body === undefined
    ? Promise.reject(new Error(`unexpected ${url}`))
    : Promise.resolve(body);
};

/** The text of the first item in a resources/read result. */
function textOf(result: { contents: unknown[] }): string {
  const [first] = result.contents;
  return typeof first === 'object' &&
    first !== null &&
    'text' in first &&
    typeof first.text === 'string'
    ? first.text
    : '';
}

describe('resources', () => {
  it('lists the challenge index and one solutions resource per challenge', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const { resources } = await client.listResources();
    assert.ok(resources.some((r) => r.uri === INDEX_URI));
    assert.ok(resources.some((r) => r.uri === 'challenges://solutions/challenge-redis'));
    const { resourceTemplates } = await client.listResourceTemplates();
    assert.deepEqual(
      resourceTemplates.map((t) => t.uriTemplate),
      ['challenges://solutions/{slug}'],
    );
  });

  it('renders the index as Markdown', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const text = textOf(await client.readResource({ uri: INDEX_URI }));
    assert.match(text, /^# Coding Challenges with shared solutions \(72\)/);
    assert.match(
      text,
      /- Build your own Redis Server \(challenges:\/\/solutions\/challenge-redis\)/,
    );
  });

  it('renders one challenge with solutions grouped by language, largest group first', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const text = textOf(
      await client.readResource({ uri: 'challenges://solutions/challenge-redis' }),
    );
    assert.match(text, /^# Build your own Redis Server/);
    assert.match(text, /34 shared solutions/);
    assert.ok(text.indexOf('## Go (14)') < text.indexOf('## Rust'));
  });

  it('answers an unknown challenge with a not-found error', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    await assert.rejects(
      client.readResource({ uri: 'challenges://solutions/challenge-nope' }),
      /No challenge named "challenge-nope"/,
    );
  });

  it('autocompletes challenge slugs', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const { completion } = await client.complete({
      ref: { type: 'ref/resource', uri: 'challenges://solutions/{slug}' },
      argument: { name: 'slug', value: 'redis' },
    });
    assert.deepEqual(completion.values, ['challenge-redis', 'challenge-redis-cli']);
  });
});

describe('prompts', () => {
  it('lists both prompts with their arguments', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const { prompts } = await client.listPrompts();
    assert.deepEqual(
      prompts.map((p) => [p.name, p.arguments?.map((a) => `${a.name}${a.required ? '' : '?'}`)]),
      [
        ['find-solutions', ['challenge', 'language?']],
        ['compare-with-community', ['challenge', 'language']],
      ],
    );
  });

  it('fills the template with the arguments', async () => {
    const { client } = await connectTestClient(fakeGitHub);
    const { messages } = await client.getPrompt({
      name: 'compare-with-community',
      arguments: { challenge: 'redis server', language: 'Go' },
    });
    const [message] = messages;
    assert.equal(message?.role, 'user');
    assert.ok(message?.content.type === 'text');
    assert.match(message.content.text, /"redis server" in Go/);
  });
});
