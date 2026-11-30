import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { parseChallengeIndex } from '../src/services/challenge-index.ts';

const snapshot = await readFile(
  new URL('./fixtures/shared-solutions-readme.md', import.meta.url),
  'utf8',
);

describe('parseChallengeIndex', () => {
  it('extracts title, path and both URLs from a TOC entry', () => {
    const [challenge] = parseChallengeIndex(
      '- [Build your own wc Tool](Solutions/challenge-wc.md)',
    );
    assert.deepEqual(challenge, {
      title: 'Build your own wc Tool',
      path: 'Solutions/challenge-wc.md',
      url: 'https://github.com/CodingChallengesFYI/SharedSolutions/blob/main/Solutions/challenge-wc.md',
      rawUrl:
        'https://raw.githubusercontent.com/CodingChallengesFYI/SharedSolutions/main/Solutions/challenge-wc.md',
    });
  });

  it('ignores links that are not challenge entries', () => {
    const markdown = [
      'Publicly shared solutions to the [Coding Challenges](https://codingchallenges.fyi/).',
      'Join the [Discord Community](https://discord.gg/zv4RKDcEKV).',
      '- [Somewhere else](https://example.com/Solutions/x.md)',
      '- [Sneaky](Solutions/../secrets.md)',
    ].join('\n');
    assert.deepEqual(parseChallengeIndex(markdown), []);
  });

  it('tolerates trailing whitespace, CRLF line endings and other list markers', () => {
    const markdown = '- [A](Solutions/a.md)   \r\n* [B](Solutions/b.md)\r\n  + [C](Solutions/c.md)';
    assert.deepEqual(
      parseChallengeIndex(markdown).map((c) => c.title),
      ['A', 'B', 'C'],
    );
  });

  it('keeps titles containing parentheses intact', () => {
    const [challenge] = parseChallengeIndex(
      '- [Build your own HTTP(S) Load Tester](Solutions/challenge-load-tester.md)',
    );
    assert.equal(challenge?.title, 'Build your own HTTP(S) Load Tester');
  });

  it('drops duplicate paths, keeping the first', () => {
    const markdown = '- [First](Solutions/x.md)\n- [Second](Solutions/x.md)';
    assert.deepEqual(
      parseChallengeIndex(markdown).map((c) => c.title),
      ['First'],
    );
  });

  it('parses every entry in a real README snapshot', () => {
    const challenges = parseChallengeIndex(snapshot);
    assert.equal(challenges.length, 72);
    assert.ok(challenges.some((c) => c.title === 'Build your own Sort Visualiser'));
  });
});
