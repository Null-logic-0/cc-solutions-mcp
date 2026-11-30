import { McpServer } from '@modelcontextprotocol/server';
import type { Logger } from './lib/logger.ts';
import { createChallengeCatalog } from './services/challenge-catalog.ts';
import type { FetchText } from './services/http.ts';
import { registerHelloTool } from './tools/hello.ts';
import { registerSolutionFinderTool } from './tools/solution-finder.ts';

export const SERVER_INFO = { name: 'cc-solutions-mcp', version: '0.3.0' } as const;

export interface ServerDependencies {
  fetchText: FetchText;
  logger: Logger;
}

export function createServer({ fetchText, logger }: ServerDependencies): McpServer {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  const catalog = createChallengeCatalog({ fetchText, logger });
  registerHelloTool(server);
  registerSolutionFinderTool(server, catalog, logger);
  return server;
}
