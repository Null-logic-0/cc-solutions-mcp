import { McpServer } from '@modelcontextprotocol/server';
import type { FetchText } from './services/shared-solutions.ts';
import { registerHelloTool } from './tools/hello.ts';
import { registerSolutionFinderTool } from './tools/solution-finder.ts';

export const SERVER_INFO = { name: 'cc-solutions-mcp', version: '0.2.0' } as const;

export interface ServerDependencies {
  fetchText: FetchText;
}

export function createServer({ fetchText }: ServerDependencies): McpServer {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  registerHelloTool(server);
  registerSolutionFinderTool(server, fetchText);
  return server;
}
