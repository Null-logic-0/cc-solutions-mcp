import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { AppError } from '../src/lib/errors.ts';
import { README_URL } from '../src/services/shared-solutions.ts';
import { outputSchema, TOOL_NAME } from '../src/tools/solution-finder.ts';
import { connectTestClient } from './helpers.ts';

const snapshot = await readFile(
  new URL('./fixtures/shared-solutions-readme.md', import.meta.url),
  'utf8',
);

const serveSnapshot = () => Promise.resolve(snapshot);
/** The text of a tool result's first content block, checked rather than assumed. */
function textOf(result: { content?: unknown }): string {
  const [first] = Array.isArray(result.content) ? (result.content as unknown[]) : [];
  return typeof first === 'object' &&
    first !== null &&
    'text' in first &&
    typeof first.text === 'string'
    ? first.text
    : '';
}

describe(`${TOOL_NAME} over MCP`, () => {
  it('is listed with its input schema', async () => {
    const { client } = await connectTestClient(serveSnapshot);
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === TOOL_NAME);
    assert.ok(tool, 'tool should be listed');
    assert.deepEqual(tool.inputSchema.required, ['challenge']);
  });

  it('returns text and structured matches from the README', async () => {
    const requested: string[] = [];
    const { client } = await connectTestClient((url) => {
      requested.push(url);
      return serveSnapshot();
    });
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    assert.equal(result.isError, undefined);
    const output = outputSchema.parse(result.structuredContent);
    assert.deepEqual(
      output.matches.map((m) => m.title),
      ['Build your own Redis Cli', 'Build your own Redis Server'],
    );
    assert.equal(output.stale, false);
    assert.deepEqual(requested, [README_URL]);
  });

  it('treats "no match" as a successful, empty result', async () => {
    const { client } = await connectTestClient(serveSnapshot);
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'xyz123' } });
    assert.equal(result.isError, undefined);
    assert.deepEqual(outputSchema.parse(result.structuredContent).matches, []);
  });

  it('rejects a one-character query before fetching anything', async () => {
    let fetches = 0;
    const { client } = await connectTestClient(() => {
      fetches++;
      return serveSnapshot();
    });
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'r' } });
    assert.equal(result.isError, true);
    assert.equal(fetches, 0);
  });

  it('turns an expected upstream failure into a clear tool error', async () => {
    const outage = new AppError('UPSTREAM_TIMEOUT', 'GitHub did not respond within 5s.', {
      retryable: true,
    });
    const { client, logs } = await connectTestClient(() => Promise.reject(outage));
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    assert.equal(result.isError, true);
    assert.equal(textOf(result), 'GitHub did not respond within 5s.');
    assert.ok(logs.some((e) => e.event === 'tool.failed' && e['code'] === 'UPSTREAM_TIMEOUT'));
  });

  it('hides the details of unexpected errors from the model but logs them', async () => {
    const { client, logs } = await connectTestClient(() =>
      Promise.reject(new TypeError('secret internal detail')),
    );
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    assert.equal(result.isError, true);
    assert.doesNotMatch(textOf(result), /secret internal detail/);
    const crash = logs.find((e) => e.event === 'tool.crashed');
    assert.match(JSON.stringify(crash), /secret internal detail/);
  });

  it('degrades to the last good index, flagged as stale, when GitHub fails', async () => {
    let call = 0;
    const { client } = await connectTestClient(() =>
      ++call === 1
        ? serveSnapshot()
        : Promise.reject(new AppError('UPSTREAM_UNAVAILABLE', 'down', { retryable: true })),
    );
    await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    const result = await client.callTool({ name: TOOL_NAME, arguments: { challenge: 'redis' } });
    assert.equal(result.isError, undefined);
    assert.equal(outputSchema.parse(result.structuredContent).stale, true);
    assert.match(textOf(result), /GitHub could not be reached/);
  });
});

describe('server metadata', () => {
  it('sends instructions that name the tool, so agents using tool search can find it', async () => {
    const { client } = await connectTestClient(serveSnapshot);
    assert.match(client.getInstructions() ?? '', new RegExp(TOOL_NAME));
  });
});
