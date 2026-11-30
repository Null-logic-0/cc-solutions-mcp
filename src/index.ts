import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createLogger, parseLogLevel } from './lib/logger.ts';
import { createServer } from './server.ts';
import { createFetchText } from './services/http.ts';

const logger = createLogger({ level: parseLogLevel(process.env.LOG_LEVEL) });
const fetchText = createFetchText({ logger });

const handle = serveStdio(() => createServer({ fetchText, logger }), {
  onerror: (error) => logger.error('transport.error', { error }),
});

function exitAfterFlush(code: number): void {
  process.stderr.write('', () => process.exit(code));
}

process.on('uncaughtException', (error) => {
  logger.error('process.uncaught_exception', { error });
  exitAfterFlush(1);
});
process.on('unhandledRejection', (reason) => {
  logger.error('process.unhandled_rejection', { error: reason });
  exitAfterFlush(1);
});

function shutdown(signal: NodeJS.Signals): void {
  logger.info('server.shutdown', { signal });
  handle.close().catch((error: unknown) => {
    logger.error('server.shutdown_failed', { error });
    process.exitCode = 1;
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

logger.info('server.started', { transport: 'stdio' });
