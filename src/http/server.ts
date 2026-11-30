import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { createMcpHandler, type McpServer } from '@modelcontextprotocol/server';
import type { Logger } from '../lib/logger.ts';
import { authenticate } from './auth.ts';
import type { RateLimiter } from './rate-limit.ts';

export interface McpHttpServerOptions {
  /** Called per request: the MCP handler is stateless and builds a server for each exchange. */
  createMcpServer: () => McpServer;
  logger: Logger;
  authToken: string;
  /** Host header values we answer to (protects against DNS rebinding). */
  allowedHosts: string[];
  rateLimiter: RateLimiter;
  now?: () => number;
}

export interface McpHttpServer {
  server: Server;
  close(): Promise<void>;
}

function send(
  res: ServerResponse,
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function hostnameOf(hostHeader: string | undefined): string | undefined {
  if (hostHeader === undefined || !URL.canParse(`http://${hostHeader}`)) return undefined;
  return new URL(`http://${hostHeader}`).hostname.toLowerCase();
}

/**
 * Serves MCP at POST /mcp (Streamable HTTP) and a health check at GET /healthz.
 * Checks run cheapest-first, and each one stops the request before any MCP work happens:
 * route → Host → Origin → rate limit → bearer token → MCP handler.
 */
export function createMcpHttpServer({
  createMcpServer,
  logger,
  authToken,
  allowedHosts,
  rateLimiter,
  now = Date.now,
}: McpHttpServerOptions): McpHttpServer {
  const handler = createMcpHandler(() => createMcpServer(), {
    onerror: (error) => logger.warn('mcp.http_error', { error }),
  });
  const mcp = toNodeHandler(handler, {
    onerror: (error) => logger.error('http.adapter_error', { error }),
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const startedAt = now();
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    res.on('finish', () => {
      // Never log headers: they carry the bearer token.
      logger.info('http.request', {
        method: req.method,
        path,
        status: res.statusCode,
        durationMs: now() - startedAt,
      });
    });

    if (path === '/healthz') {
      return req.method === 'GET'
        ? send(res, 200, { status: 'ok' })
        : send(res, 405, { error: 'method not allowed' });
    }
    if (path !== '/mcp') return send(res, 404, { error: 'not found' });

    const host = hostnameOf(req.headers.host);
    if (host === undefined || !allowedHosts.includes(host)) {
      return send(res, 403, { error: 'host not allowed' });
    }
    // MCP clients are programs, not web pages. A browser Origin means a page is trying to
    // reach this server (for example through DNS rebinding), so refuse it.
    if (req.headers.origin !== undefined) {
      return send(res, 403, { error: 'browser requests are not allowed' });
    }

    // Rate limit before auth, so token guessing is throttled too.
    const decision = rateLimiter.take(req.socket.remoteAddress ?? 'unknown');
    if (!decision.allowed) {
      return send(
        res,
        429,
        { error: 'too many requests' },
        {
          'retry-after': String(Math.ceil(decision.retryAfterMs / 1000)),
        },
      );
    }

    const auth = authenticate(req.headers.authorization, authToken);
    if (auth === undefined) {
      return send(
        res,
        401,
        { error: 'missing or invalid bearer token' },
        {
          'www-authenticate': 'Bearer realm="cc-solutions-mcp"',
        },
      );
    }

    await mcp(Object.assign(req, { auth }), res);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      logger.error('http.unhandled_error', { error });
      if (res.headersSent) res.destroy();
      else send(res, 500, { error: 'internal error' });
    });
  });

  return {
    server,
    async close() {
      await handler.close();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeIdleConnections();
      });
    },
  };
}
