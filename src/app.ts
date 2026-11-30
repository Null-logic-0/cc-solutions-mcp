import type { Config } from './config.ts';
import type { Logger } from './lib/logger.ts';
import { createChallengeCatalog, type ChallengeCatalog } from './services/challenge-catalog.ts';
import { listSolutionPages } from './services/github-api.ts';
import { createCachedFetchText } from './services/http-cache.ts';
import { createConditionalFetch, type FetchText } from './services/http.ts';

export interface AppDependencies {
  fetchText: FetchText;
  catalog: ChallengeCatalog;
  logger: Logger;
}

/**
 * Builds the long-lived parts of the server exactly once per process: the HTTP cache and the
 * catalog (with its last-known-good copy). Over HTTP, an McpServer is created per request,
 * so anything that must survive between requests has to live here, not inside createServer.
 */
export function createAppDependencies(config: Config, logger: Logger): AppDependencies {
  const fetchText = createCachedFetchText({
    fetch: createConditionalFetch({ logger, timeoutMs: config.httpTimeoutMs }),
    logger,
    defaultTtlMs: config.cache.defaultTtlMs,
    maxEntries: config.cache.maxEntries,
  });
  const catalog = createChallengeCatalog({
    fetchText,
    logger,
    listSolutionPages: () => listSolutionPages(fetchText, config.githubToken),
  });
  return { fetchText, catalog, logger };
}
