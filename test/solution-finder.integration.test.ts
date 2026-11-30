import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createServer } from '../src/server.ts';
import { README_URL } from '../src/services/shared-solutions.ts';
import { TOOL_NAME } from '../src/tools/solution-finder.ts';

const snapshot = await readFile(
  new URL('./fixtures/shared-solutions-readme.md', import.meta.url),
  'utf8',
);

describe(`${TOOL_NAME} over MCP`, () => {
  const requestedUrls: string[] = [];
  const client = new Client({ name: 'integration-test', version: '1.0.0' });

  before(async () => {
    const server = createServer({
      fetchText: (url) => {
        requestedUrls.push(url);
        return Promise.resolve(snapshot);
      },
    });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  after(() => client.close());

  it('is listed with its input schema', async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === TOOL_NAME);
    assert.ok(tool, 'tool should be listed');
    assert.deepEqual(tool.inputSchema.required, ['challenge']);
  });

  it('returns text and structured matches from the README', async () => {
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    assert.equal(result.isError, undefined);
    assert.deepEqual(result.structuredContent, {
      query: 'redis',
      matches: [
        {
          title: 'Build your own Redis Cli',
          url: 'https://github.com/CodingChallengesFYI/SharedSolutions/blob/main/Solutions/challenge-redis-cli.md',
          rawUrl:
            'https://raw.githubusercontent.com/CodingChallengesFYI/SharedSolutions/main/Solutions/challenge-redis-cli.md',
        },
        {
          title: 'Build your own Redis Server',
          url: 'https://github.com/CodingChallengesFYI/SharedSolutions/blob/main/Solutions/challenge-redis.md',
          rawUrl:
            'https://raw.githubusercontent.com/CodingChallengesFYI/SharedSolutions/main/Solutions/challenge-redis.md',
        },
      ],
    });
    assert.deepEqual(requestedUrls.at(-1), README_URL);
  });

  it('treats "no match" as a successful, empty result', async () => {
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'xyz123' } });
    assert.equal(result.isError, undefined);
    assert.deepEqual(result.structuredContent, { query: 'xyz123', matches: [] });
  });

  it('rejects a one-character query before fetching anything', async () => {
    const callsBefore = requestedUrls.length;
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'r' } });
    assert.equal(result.isError, true);
    assert.equal(requestedUrls.length, callsBefore);
  });
});
