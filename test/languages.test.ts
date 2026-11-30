import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { displayLanguage, languagesIn } from '../src/services/languages.ts';

const names = (text: string): string[] => [...languagesIn(text)];

describe('languagesIn', () => {
  it('normalizes case and aliases', () => {
    assert.deepEqual(names('Typescript'), ['typescript']);
    assert.deepEqual(names('TS'), ['typescript']);
    assert.deepEqual(names('Golang'), ['go']);
    assert.deepEqual(names('JS'), ['javascript']);
  });

  it('matches whole languages, never substrings', () => {
    assert.deepEqual(names('Java'), ['java']);
    assert.deepEqual(names('JavaScript'), ['javascript']);
    assert.deepEqual(names('C'), ['c']);
    assert.deepEqual(names('C++ 17'), ['c++']);
    assert.deepEqual(names('C#'), ['c#']);
  });

  it('ignores frameworks and filler words next to a language', () => {
    assert.deepEqual(names('Golang/React'), ['go']);
    assert.deepEqual(names('Nestjs: TypeScript'), ['typescript']);
    assert.deepEqual(names('Lua (with LÖVE2D)'), ['lua']);
    assert.deepEqual(names('Rust + htmx'), ['rust']);
    assert.deepEqual(names('NodeJS(Typescript)'), ['typescript']);
  });

  it('infers JavaScript from a runtime when no language is named', () => {
    assert.deepEqual(names('Node.js'), ['javascript']);
    assert.deepEqual(names('p5js'), ['javascript']);
  });

  it('keeps every language from multi-language cells', () => {
    assert.deepEqual(names('HTML, CSS, Javascript'), ['html', 'css', 'javascript']);
    assert.deepEqual(names('Java/Ruby'), ['java', 'ruby']);
  });

  it('does not guess at typos', () => {
    assert.deepEqual(names('JacaScript'), ['jacascript']);
  });
});

describe('displayLanguage', () => {
  it('uses known spellings and capitalizes the rest', () => {
    assert.equal(displayLanguage('javascript'), 'JavaScript');
    assert.equal(displayLanguage('go'), 'Go');
    assert.equal(displayLanguage('c++'), 'C++');
  });
});
