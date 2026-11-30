import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { createAppDependencies, type AppDependencies } from './app.ts';
import { ConfigError, describeConfig, loadConfig, type Config } from './config.ts';
import { createRateLimiter } from './http/rate-limit.ts';
import { createMcpHttpServer } from './http/server.ts';
import { createLogger, type Logger } from './lib/logger.ts';
import { createServer } from './server.ts';

function loadConfigOrExit(): Config {
  try {
    return loadConfig();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${error.message}\n`);
    return process.exit(78); // EX_CONFIG from sysexits.h: "configuration error"
  }
}

/** Each transport returns a function that stops it gracefully. */
type Stop = () => Promise<void>;

function startStdio(deps: AppDependencies, logger: Logger): Stop {
  const handle = serveStdio(() => createServer(deps), {
    onerror: (error) => logger.error('transport.error', { error }),
  });
  logger.info('server.started', { transport: 'stdio' });
  return () => handle.close();
}

function startHttp(config: Config, deps: AppDependencies, logger: Logger): Stop {
  const { authToken } = config.http;
  if (authToken === undefined)
    throw new Error('unreachable: config requires MCP_AUTH_TOKEN for http');

  const http = createMcpHttpServer({
    createMcpServer: () => createServer(deps),
    logger,
    authToken,
    allowedHosts: config.http.allowedHosts,
    rateLimiter: createRateLimiter({ perMinute: config.http.rateLimitPerMinute }),
  });
  http.server.listen(config.http.port, config.http.host, () => {
    const address = http.server.address(); // AddressInfo for TCP; a string for Unix sockets
    const port = typeof address === 'object' && address !== null ? address.port : config.http.port;
    logger.info('server.started', {
      transport: 'http',
      url: `http://${config.http.host}:${port}/mcp`,
    });
  });
  return () => http.close();
}

const config = loadConfigOrExit();
const logger = createLogger({ level: config.logLevel });
logger.info('config.loaded', describeConfig(config));
const deps = createAppDependencies(config, logger);
const stop =
  config.transport === 'http' ? startHttp(config, deps, logger) : startStdio(deps, logger);

/** Exits once stderr has flushed, so the last log line isn't lost. */
function exitAfterFlush(code: number): void {
  process.stderr.write('', () => process.exit(code));
}

// Last-resort boundary: anything that escaped every try/catch. The process state is now
// unknown, so log it and exit; a supervisor (MCP client, Docker) restarts the server.
process.on('uncaughtException', (error) => {
  logger.error('process.uncaught_exception', { error });
  exitAfterFlush(1);
});
process.on('unhandledRejection', (reason) => {
  logger.error('process.unhandled_rejection', { error: reason });
  exitAfterFlush(1);
});

let stopping = false;
function shutdown(signal: NodeJS.Signals): void {
  if (stopping) return;
  stopping = true;
  logger.info('server.shutdown', { signal });
  // Don't let a stuck connection keep the process alive forever.
  setTimeout(() => exitAfterFlush(1), 5_000).unref();
  stop().catch((error: unknown) => {
    logger.error('server.shutdown_failed', { error });
    process.exitCode = 1;
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
