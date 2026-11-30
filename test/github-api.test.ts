import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import {
  listSolutionPages,
  SOLUTIONS_DIRECTORY_URL,
  titleFromPath,
} from '../src/services/github-api.ts';
import type { RequestOptions } from '../src/services/http.ts';

/** A fetchText that returns one body and records what it was asked for. */
function respondWith(body: string) {
  const calls: { url: string; options: RequestOptions | undefined }[] = [];
  const fetchText = (url: string, options?: RequestOptions) => {
    calls.push({ url, options });
    return Promise.resolve(body);
  };
  return { fetchText, calls };
}

const listing = JSON.stringify([
  { name: 'challenge-wc.md', path: 'Solutions/challenge-wc.md', type: 'file', size: 1 },
  { name: 'challenge-tr.md', path: 'Solutions/challenge-tr.md', type: 'file', sha: 'x' },
  { name: 'images', path: 'Solutions/images', type: 'dir' },
  { name: 'notes.txt', path: 'Solutions/notes.txt', type: 'file' },
]);

describe('listSolutionPages', () => {
  it('returns only Markdown files from the Solutions folder', async () => {
    const { fetchText } = respondWith(listing);
    assert.deepEqual(await listSolutionPages(fetchText), [
      'Solutions/challenge-wc.md',
      'Solutions/challenge-tr.md',
    ]);
  });

  it('calls the contents API with GitHub headers, adding the token only when given', async () => {
    const anonymous = respondWith(listing);
    await listSolutionPages(anonymous.fetchText);
    assert.equal(anonymous.calls[0]?.url, SOLUTIONS_DIRECTORY_URL);
    assert.equal(anonymous.calls[0]?.options?.headers?.['Accept'], 'application/vnd.github+json');
    assert.equal(anonymous.calls[0]?.options?.headers?.['Authorization'], undefined);

    const authenticated = respondWith(listing);
    await listSolutionPages(authenticated.fetchText, 'ghp_secret');
    assert.equal(authenticated.calls[0]?.options?.headers?.['Authorization'], 'Bearer ghp_secret');
  });

  it('reports malformed JSON and unexpected shapes as INVALID_RESPONSE', async () => {
    for (const body of ['<html>not json</html>', '{"message":"Not Found"}']) {
      await assert.rejects(listSolutionPages(respondWith(body).fetchText), (error) => {
        assert.ok(error instanceof AppError);
        assert.equal(error.code, 'INVALID_RESPONSE');
        return true;
      });
    }
  });
});

describe('titleFromPath', () => {
  it('builds a README-style title from the file name', () => {
    assert.equal(
      titleFromPath('Solutions/challenge-dns-forwarder.md'),
      'Build your own Dns Forwarder',
    );
    assert.equal(titleFromPath('Solutions/challenge-tr.md'), 'Build your own Tr');
  });
});
