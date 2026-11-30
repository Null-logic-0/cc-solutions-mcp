import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.ts';
import { fetchText } from './services/shared-solutions.ts';

const handle = serveStdio(() => createServer({ fetchText }), {
  onerror: (error) => console.error('[cc-solutions-mcp] transport error:', error),
});

function shutdown(signal: NodeJS.Signals): void {
  console.error(`[cc-solutions-mcp] ${signal} received, shutting down`);
  handle.close().catch((error: unknown) => {
    console.error('[cc-solutions-mcp] error during shutdown:', error);
    process.exitCode = 1;
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.error('[cc-solutions-mcp] running on stdio');
