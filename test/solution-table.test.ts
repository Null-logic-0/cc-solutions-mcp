import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { parseSolutionTable } from '../src/services/solution-table.ts';

const fixture = (name: string) => readFile(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const table = (...rows: string[]) =>
  ['# Title', '', '| No. | Solution | Language | Author |', '|---|---|---|---|', ...rows].join(
    '\n',
  );

describe('parseSolutionTable', () => {
  it('reads name, url, language and author from a row', () => {
    const parsed = parseSolutionTable(
      table(
        '| 1 | [wc-tool](https://github.com/a/wc-tool) | Go | [andre](https://github.com/andre) |',
      ),
    );
    assert.deepEqual(parsed, {
      skippedRows: 0,
      solutions: [
        {
          name: 'wc-tool',
          url: 'https://github.com/a/wc-tool',
          language: 'Go',
          author: 'andre',
          authorUrl: 'https://github.com/andre',
        },
      ],
    });
  });

  it('finds columns by header name, whatever their order', () => {
    const markdown = [
      '| Author | Language | Solution |',
      '| :--- | :---: | ---: |',
      '| bob | Rust | [r](https://example.com/r) |',
    ].join('\n');
    const [solution] = parseSolutionTable(markdown)?.solutions ?? [];
    assert.equal(solution?.language, 'Rust');
    assert.equal(solution?.author, 'bob');
    assert.equal(solution?.authorUrl, undefined);
  });

  it('skips rows without a usable http(s) link', () => {
    const parsed = parseSolutionTable(
      table(
        '| 1 | no link here | Go | x |',
        '| 2 | [evil](javascript:alert(1)) | Go | x |',
        '| 3 | [ok](https://example.com/ok) | Go | x |',
      ),
    );
    assert.equal(parsed?.skippedRows, 2);
    assert.deepEqual(
      parsed?.solutions.map((s) => s.name),
      ['ok'],
    );
  });

  it('takes the first link when a cell has several, and keeps escaped pipes', () => {
    const parsed = parseSolutionTable(
      table('| 1 | [Engine](https://e.com) - [Play](https://p.com) | Java \\| Kotlin | x |'),
    );
    assert.equal(parsed?.solutions[0]?.url, 'https://e.com/');
    assert.equal(parsed?.solutions[0]?.language, 'Java | Kotlin');
  });

  it('stops at the end of the table', () => {
    const markdown = `${table('| 1 | [a](https://a.com) | Go | x |')}\n\nSome text\n| 2 | [b](https://b.com) | Go | x |`;
    assert.equal(parseSolutionTable(markdown)?.solutions.length, 1);
  });

  it('returns undefined when there is no solutions table', () => {
    assert.equal(parseSolutionTable('# Nothing here\n\n| a | b |\n|---|---|'), undefined);
  });

  it('parses real pages completely', async () => {
    assert.equal(parseSolutionTable(await fixture('solutions-redis.md'))?.solutions.length, 34);
    const wc = parseSolutionTable(await fixture('solutions-wc.md'));
    assert.equal(wc?.solutions.length, 159);
    assert.equal(wc?.skippedRows, 0);
  });
});
