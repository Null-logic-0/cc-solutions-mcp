import * as z from 'zod/v4';
import type { LogLevel } from './lib/logger.ts';

/** Comma-separated list, e.g. "localhost,mcp.example.com". */
const list = z.string().transform((value) =>
  value
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean),
);

const envSchema = z
  .object({
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    GITHUB_TOKEN: z.string().optional(),
    HTTP_TIMEOUT_MS: z.coerce.number().int().positive().default(5_000),
    CACHE_DEFAULT_TTL_MS: z.coerce.number().int().nonnegative().default(60_000),
    CACHE_MAX_ENTRIES: z.coerce.number().int().positive().default(200),
    MCP_TRANSPORT: z.enum(['stdio', 'http']).default('stdio'),
    HOST: z.string().default('127.0.0.1'),
    PORT: z.coerce.number().int().min(0).max(65_535).default(3_000),
    MCP_AUTH_TOKEN: z.string().min(32, 'must be at least 32 characters').optional(),
    ALLOWED_HOSTS: list.default(['localhost', '127.0.0.1', '[::1]']),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(60),
  })
  .superRefine((env, ctx) => {
    if (env.MCP_TRANSPORT === 'http' && env.MCP_AUTH_TOKEN === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['MCP_AUTH_TOKEN'],
        message: 'is required when MCP_TRANSPORT=http',
      });
    }
  });

export interface Config {
  logLevel: LogLevel;
  githubToken: string | undefined;
  httpTimeoutMs: number;
  cache: { defaultTtlMs: number; maxEntries: number };
  transport: 'stdio' | 'http';
  http: {
    host: string;
    port: number;
    authToken: string | undefined;
    allowedHosts: string[];
    rateLimitPerMinute: number;
  };
}

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/**
 * Reads and validates configuration once, at startup. Invalid settings stop the process
 * immediately with every problem listed, instead of failing later in the middle of a request.
 */
export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  // "GITHUB_TOKEN=" in a shell or .env file means "unset", not "empty token".
  const present = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const parsed = envSchema.safeParse(present);
  if (!parsed.success) {
    const problems = parsed.error.issues.map(
      (issue) => `  ${issue.path.join('.')}: ${issue.message}`,
    );
    throw new ConfigError(`Invalid configuration:\n${problems.join('\n')}`);
  }
  const e = parsed.data;
  return {
    logLevel: e.LOG_LEVEL,
    githubToken: e.GITHUB_TOKEN,
    httpTimeoutMs: e.HTTP_TIMEOUT_MS,
    cache: { defaultTtlMs: e.CACHE_DEFAULT_TTL_MS, maxEntries: e.CACHE_MAX_ENTRIES },
    transport: e.MCP_TRANSPORT,
    http: {
      host: e.HOST,
      port: e.PORT,
      authToken: e.MCP_AUTH_TOKEN,
      allowedHosts: e.ALLOWED_HOSTS,
      rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    },
  };
}

const secret = (value: string | undefined): string => (value === undefined ? 'not set' : 'set');

/** The configuration as it is safe to log: secrets are reduced to "set" / "not set". */
export function describeConfig(config: Config): Record<string, unknown> {
  return {
    ...config,
    githubToken: secret(config.githubToken),
    http: { ...config.http, authToken: secret(config.http.authToken) },
  };
}
