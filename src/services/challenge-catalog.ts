import { AppError, isAppError } from '../lib/errors.ts';
import type { Logger } from '../lib/logger.ts';
import { parseChallengeIndex, type Challenge } from './challenge-index.ts';
import { titleFromPath } from './github-api.ts';
import type { FetchText } from './http.ts';
import { HTML_BASE_URL, RAW_BASE_URL, README_URL } from './shared-solutions.ts';

export interface CatalogSnapshot {
  challenges: Challenge[];
  fetchedAt: Date;
  /** True when GitHub failed and this is the last copy that loaded successfully. */
  stale: boolean;
}

export interface ChallengeCatalog {
  load(): Promise<CatalogSnapshot>;
}

export interface ChallengeCatalogOptions {
  fetchText: FetchText;
  logger: Logger;
  /**
   * Optional second source: every solutions page in the repository (GitHub API).
   * Pages it finds that the README doesn't link are added to the catalog.
   */
  listSolutionPages?: () => Promise<string[]>;
  now?: () => Date;
}

/** Challenges for solution pages the README doesn't link, titled from their file names. */
export function unlistedChallenges(listed: Challenge[], paths: string[]): Challenge[] {
  const known = new Set(listed.map((c) => c.path));
  return paths
    .filter((path) => !known.has(path))
    .map((path) => ({
      title: titleFromPath(path),
      path,
      url: new URL(path, HTML_BASE_URL).href,
      rawUrl: new URL(path, RAW_BASE_URL).href,
    }));
}

/** Loads the challenge list, falling back to the last good copy when GitHub has an expected failure. */
export function createChallengeCatalog({
  fetchText,
  logger,
  listSolutionPages,
  now = () => new Date(),
}: ChallengeCatalogOptions): ChallengeCatalog {
  /** The extra source is best-effort: if it fails, the README alone is still a good answer. */
  async function listPagesOrNothing(): Promise<string[]> {
    if (!listSolutionPages) return [];
    try {
      return await listSolutionPages();
    } catch (error) {
      if (!isAppError(error)) throw error;
      logger.warn('catalog.page_listing_unavailable', { code: error.code });
      return [];
    }
  }

  let lastGood: { challenges: Challenge[]; fetchedAt: Date } | undefined;

  async function loadFresh(): Promise<{ challenges: Challenge[]; fetchedAt: Date }> {
    // Both sources in parallel: total latency is the slower one, not the sum.
    const [markdown, pagePaths] = await Promise.all([fetchText(README_URL), listPagesOrNothing()]);
    const listed = parseChallengeIndex(markdown);
    if (listed.length === 0) {
      throw new AppError(
        'UNEXPECTED_FORMAT',
        'The Shared Solutions README no longer contains a challenge list this server can read. ' +
          'Its format has probably changed; the server needs an update.',
        {
          retryable: false,
          details: { url: README_URL, bytes: markdown.length, preview: markdown.slice(0, 200) },
        },
      );
    }
    const unlisted = unlistedChallenges(listed, pagePaths);
    if (unlisted.length > 0) {
      logger.debug('catalog.unlisted_pages', { count: unlisted.length });
    }
    return { challenges: [...listed, ...unlisted], fetchedAt: now() };
  }

  return {
    async load() {
      try {
        lastGood = await loadFresh();
        logger.debug('catalog.loaded', { challenges: lastGood.challenges.length });
        return { ...lastGood, stale: false };
      } catch (error) {
        // Degrade only for failures we understand. A bug should surface, not hide behind old data.
        if (lastGood && isAppError(error)) {
          logger.warn('catalog.serving_stale', {
            code: error.code,
            fetchedAt: lastGood.fetchedAt.toISOString(),
          });
          return { ...lastGood, stale: true };
        }
        throw error;
      }
    },
  };
}
