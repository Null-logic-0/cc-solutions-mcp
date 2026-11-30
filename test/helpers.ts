import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createLogger, type Logger } from '../src/lib/logger.ts';
import { createServer } from '../src/server.ts';
import { createChallengeCatalog } from '../src/services/challenge-catalog.ts';
import type { FetchText } from '../src/services/http.ts';

export type LogEntry = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A logger that records entries instead of writing to stderr. */
export function captureLogger(): { logger: Logger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const logger = createLogger({
    level: 'debug',
    write: (line) => {
      const entry: unknown = JSON.parse(line);
      if (isRecord(entry)) entries.push(entry);
    },
  });
  return { logger, entries };
}

/** The server's long-lived dependencies, built over a fake fetchText. */
export function createTestDependencies(fetchText: FetchText) {
  const { logger, entries } = captureLogger();
  const catalog = createChallengeCatalog({ fetchText, logger });
  return { deps: { fetchText, catalog, logger }, logs: entries };
}

/** A real MCP client connected in-process to a real server with fake dependencies. */
export async function connectTestClient(fetchText: FetchText) {
  const { deps, logs: entries } = createTestDependencies(fetchText);
  const server = createServer(deps);
  const client = new Client({ name: 'test', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return { client, logs: entries };
}
