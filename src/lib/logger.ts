/**
 * Structured logging: one JSON object per line on stderr.
 * stdout belongs to the MCP protocol, so logs must never go there.
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
export type LogFields = Record<string, unknown>;

export interface Logger {
  debug(event: string, fields?: LogFields): void;
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

const SEVERITY: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

function isLogLevel(value: string): value is LogLevel {
  return Object.hasOwn(SEVERITY, value);
}

export function parseLogLevel(value: string | undefined, fallback: LogLevel = 'info'): LogLevel {
  return value !== undefined && isLogLevel(value) ? value : fallback;
}

export function serializeError(error: unknown): unknown {
  if (!(error instanceof Error)) return error;
  const extra = Object.fromEntries(Object.entries(error));
  return {
    name: error.name,
    message: error.message,
    ...extra,
    stack: error.stack,
    ...(error.cause === undefined ? {} : { cause: serializeError(error.cause) }),
  };
}

export interface LoggerOptions {
  level?: LogLevel;
  write?: (line: string) => void;
  now?: () => Date;
}

export function createLogger({
  level = 'info',
  write = (line) => process.stderr.write(line),
  now = () => new Date(),
}: LoggerOptions = {}): Logger {
  const log = (entryLevel: LogLevel, event: string, fields: LogFields = {}): void => {
    if (SEVERITY[entryLevel] < SEVERITY[level]) return;
    const safeFields = Object.fromEntries(
      Object.entries(fields).map(([key, value]) => [key, serializeError(value)]),
    );
    write(
      `${JSON.stringify({ time: now().toISOString(), level: entryLevel, event, ...safeFields })}\n`,
    );
  };

  return {
    debug: (event, fields) => log('debug', event, fields),
    info: (event, fields) => log('info', event, fields),
    warn: (event, fields) => log('warn', event, fields),
    error: (event, fields) => log('error', event, fields),
  };
}
