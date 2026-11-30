import { McpServer } from '@modelcontextprotocol/server';
import { registerHelloTool } from './tools/hello.ts';

export const SERVER_INFO = { name: 'cc-solutions-mcp', version: '0.1.0' } as const;

export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: {} } });
  registerHelloTool(server);
  return server;
}
