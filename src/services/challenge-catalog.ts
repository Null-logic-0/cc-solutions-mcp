import { AppError, isAppError } from '../lib/errors.ts';
import type { Logger } from '../lib/logger.ts';
import { parseChallengeIndex, type Challenge } from './challenge-index.ts';
import type { FetchText } from './http.ts';
import { README_URL } from './shared-solutions.ts';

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
  now?: () => Date;
}

/** Loads the challenge list, falling back to the last good copy when GitHub has an expected failure. */
export function createChallengeCatalog({
  fetchText,
  logger,
  now = () => new Date(),
}: ChallengeCatalogOptions): ChallengeCatalog {
  let lastGood: { challenges: Challenge[]; fetchedAt: Date } | undefined;

  async function loadFresh(): Promise<{ challenges: Challenge[]; fetchedAt: Date }> {
    const markdown = await fetchText(README_URL);
    const challenges = parseChallengeIndex(markdown);
    if (challenges.length === 0) {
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
    return { challenges, fetchedAt: now() };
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
