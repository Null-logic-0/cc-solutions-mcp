import assert from 'node:assert/strict';
import { request } from 'node:http';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createRateLimiter } from '../src/http/rate-limit.ts';
import { createMcpHttpServer, type McpHttpServer } from '../src/http/server.ts';
import { createServer } from '../src/server.ts';
import { README_URL } from '../src/services/shared-solutions.ts';
import { createTestDependencies } from './helpers.ts';

const TOKEN = 'test-token-0123456789abcdef0123456789';
const readme = await readFile(
  new URL('./fixtures/shared-solutions-readme.md', import.meta.url),
  'utf8',
);

/** Raw HTTP, so tests can set headers fetch won't let us forge (like Host). */
function send(
  port: number,
  {
    method = 'POST',
    path = '/mcp',
    headers = {},
  }: { method?: string; path?: string; headers?: Record<string, string> },
): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end(method === 'POST' ? '{}' : undefined);
  });
}

describe('MCP over Streamable HTTP', () => {
  let http: McpHttpServer;
  let port = 0;

  before(async () => {
    const { deps } = createTestDependencies((url) =>
      url === README_URL ? Promise.resolve(readme) : Promise.reject(new Error(url)),
    );
    http = createMcpHttpServer({
      createMcpServer: () => createServer(deps),
      logger: deps.logger,
      authToken: TOKEN,
      allowedHosts: ['127.0.0.1', 'localhost'],
      rateLimiter: createRateLimiter({ perMinute: 1_000 }),
    });
    await new Promise<void>((resolve) => http.server.listen(0, '127.0.0.1', resolve));
    const address = http.server.address();
    port = typeof address === 'object' && address !== null ? address.port : 0;
  });

  after(() => http.close());

  it('answers the health check without authentication', async () => {
    const res = await send(port, { method: 'GET', path: '/healthz' });
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { status: 'ok' });
  });

  it('rejects requests without a valid bearer token', async () => {
    const missing = await send(port, {});
    assert.equal(missing.status, 401);
    assert.match(String(missing.headers['www-authenticate']), /^Bearer/);
    const wrong = await send(port, { headers: { authorization: 'Bearer not-the-token' } });
    assert.equal(wrong.status, 401);
  });

  it('rejects unknown Host headers and browser origins (DNS rebinding protection)', async () => {
    const auth = { authorization: `Bearer ${TOKEN}` };
    assert.equal((await send(port, { headers: { ...auth, host: 'evil.example' } })).status, 403);
    assert.equal(
      (await send(port, { headers: { ...auth, origin: 'https://evil.example' } })).status,
      403,
    );
  });

  it('returns 404 for other paths', async () => {
    assert.equal((await send(port, { method: 'GET', path: '/admin' })).status, 404);
  });

  it('serves a real MCP client end to end', async () => {
    const client = new Client({ name: 'http-test', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`), {
      requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
    });
    await client.connect(transport);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ['hello', 'CodingChallengesSolutionFinder', 'CodingChallengesSolutionsByLanguage'],
    );
    const result = await client.callTool({ name: 'hello', arguments: { name: 'HTTP' } });
    assert.deepEqual(result.content, [{ type: 'text', text: 'Hello, HTTP' }]);
    await client.close();
  });
});

describe('HTTP rate limiting', () => {
  it('answers 429 with Retry-After once a client exceeds its budget', async () => {
    const { deps } = createTestDependencies(() => Promise.reject(new Error('unused')));
    const http = createMcpHttpServer({
      createMcpServer: () => createServer(deps),
      logger: deps.logger,
      authToken: TOKEN,
      allowedHosts: ['127.0.0.1'],
      rateLimiter: createRateLimiter({ perMinute: 2 }),
    });
    await new Promise<void>((resolve) => http.server.listen(0, '127.0.0.1', resolve));
    const address = http.server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const statuses = [];
      for (let i = 0; i < 3; i++) statuses.push((await send(port, {})).status);
      assert.deepEqual(statuses, [401, 401, 429]); // throttled even before auth
      const limited = await send(port, {});
      assert.equal(limited.status, 429);
      assert.equal(limited.headers['retry-after'], '30');
    } finally {
      await http.close();
    }
  });
});
