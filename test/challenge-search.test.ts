import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Challenge } from '../src/services/challenge-index.ts';
import { normalize, searchChallenges } from '../src/services/challenge-search.ts';

function challenge(title: string): Challenge {
  return { title, path: `Solutions/${title}.md`, url: '', rawUrl: '' };
}

const challenges = [
  'Build your own Redis Server',
  'Build your own Redis Cli',
  'Build your own JSON Parser',
  'Build your own Load Balancer',
  'Build your own HTTP(S) Load Tester',
  'Build Your own Spell Checker using Bloom Filter',
  'Build your own wc Tool',
].map(challenge);

const titles = (query: string): string[] =>
  searchChallenges(challenges, query).map((m) => m.challenge.title);

describe('normalize', () => {
  it('lowercases, strips punctuation and the "build your own" prefix', () => {
    assert.equal(normalize('Build Your Own HTTP(S) Load-Tester'), 'http s load tester');
  });

  it('removes accents', () => {
    assert.equal(normalize('Café'), 'cafe');
  });
});

describe('searchChallenges', () => {
  it('is case-insensitive and matches partial names', () => {
    assert.deepEqual(titles('REDIS'), ['Build your own Redis Cli', 'Build your own Redis Server']);
  });

  it('ranks an exact name above prefix and substring matches', () => {
    const extra = [...challenges, challenge('Build your own Load')];
    const ranked = searchChallenges(extra, 'load').map((m) => m.challenge.title);
    assert.deepEqual(ranked, [
      'Build your own Load',
      'Build your own Load Balancer',
      'Build your own HTTP(S) Load Tester',
    ]);
  });

  it('matches query tokens in any order by prefix', () => {
    assert.deepEqual(titles('bloom spell'), ['Build Your own Spell Checker using Bloom Filter']);
    assert.deepEqual(titles('load bal'), ['Build your own Load Balancer']);
  });

  it('accepts the full title with the boilerplate prefix', () => {
    assert.deepEqual(titles('build your own wc'), ['Build your own wc Tool']);
  });

  it('returns nothing for no match or an empty query', () => {
    assert.deepEqual(titles('xyz123'), []);
    assert.deepEqual(titles('  !!  '), []);
  });

  it('respects the result limit', () => {
    assert.equal(searchChallenges(challenges, 'build your own', 3).length, 0);
    assert.equal(searchChallenges(challenges, 'o', 2).length, 2);
  });
});
