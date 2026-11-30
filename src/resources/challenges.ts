import {
  ResourceNotFoundError,
  ResourceTemplate,
  type McpServer,
} from '@modelcontextprotocol/server';
import { isAppError } from '../lib/errors.ts';
import type { Logger } from '../lib/logger.ts';
import type { ChallengeCatalog } from '../services/challenge-catalog.ts';
import type { Challenge } from '../services/challenge-index.ts';
import type { FetchText } from '../services/http.ts';
import { displayLanguage, languagesIn } from '../services/languages.ts';
import { parseSolutionTable, type Solution } from '../services/solution-table.ts';

export const INDEX_URI = 'challenges://index';
const SOLUTIONS_TEMPLATE = 'challenges://solutions/{slug}';
const SLUG = /^[\w.-]+$/;

/** Public data, identical for every client: shared caches may keep it for a minute. */
const CACHE_HINT = { ttlMs: 60_000, cacheScope: 'public' } as const;

/** "Solutions/challenge-redis.md" -> "challenge-redis" */
export const slugOf = (challenge: Challenge): string =>
  challenge.path.replace(/^Solutions\//, '').replace(/\.md$/, '');

const solutionsUri = (challenge: Challenge): string =>
  `challenges://solutions/${slugOf(challenge)}`;

function renderIndex(challenges: Challenge[], stale: boolean): string {
  const lines = challenges
    .toSorted((a, b) => a.title.localeCompare(b.title))
    .map((c) => `- ${c.title} (${solutionsUri(c)})`);
  const note = stale ? '\n\n_GitHub was unreachable; this list may be out of date._' : '';
  return `# Coding Challenges with shared solutions (${challenges.length})\n\n${lines.join('\n')}${note}`;
}

function renderSolutions(challenge: Challenge, solutions: Solution[]): string {
  const byLanguage = new Map<string, Solution[]>();
  for (const solution of solutions) {
    const language = displayLanguage([...languagesIn(solution.language)][0] ?? 'other');
    byLanguage.set(language, [...(byLanguage.get(language) ?? []), solution]);
  }
  const sections = [...byLanguage.entries()]
    .toSorted(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))
    .map(([language, list]) => {
      const items = list.map((s) => `- [${s.name}](${s.url}) by ${s.author}`);
      return `## ${language} (${list.length})\n\n${items.join('\n')}`;
    });
  return `# ${challenge.title}\n\n${solutions.length} shared solutions: ${challenge.url}\n\n${sections.join('\n\n')}`;
}

/** Resources report failures as protocol errors; only our own messages are safe to pass on. */
function toResourceError(error: unknown, logger: Logger, uri: string): Error {
  if (isAppError(error) || error instanceof ResourceNotFoundError) return error;
  logger.error('resource.crashed', { uri, error });
  return new Error('The server hit an unexpected internal error. Details were written to its log.');
}

export function registerChallengeResources(
  server: McpServer,
  { catalog, fetchText }: { catalog: ChallengeCatalog; fetchText: FetchText },
  logger: Logger,
): void {
  server.registerResource(
    'challenge-index',
    INDEX_URI,
    {
      title: 'All Coding Challenges',
      description:
        'Every Coding Challenge with community solutions, with a link to each solutions resource.',
      mimeType: 'text/markdown',
      cacheHint: CACHE_HINT,
    },
    async (uri) => {
      try {
        const { challenges, stale } = await catalog.load();
        return {
          contents: [
            { uri: uri.href, mimeType: 'text/markdown', text: renderIndex(challenges, stale) },
          ],
        };
      } catch (error) {
        throw toResourceError(error, logger, uri.href);
      }
    },
  );

  const findChallenge = async (slug: string): Promise<Challenge | undefined> => {
    if (!SLUG.test(slug)) return undefined;
    const { challenges } = await catalog.load();
    return challenges.find((c) => slugOf(c) === slug);
  };

  server.registerResource(
    'challenge-solutions',
    new ResourceTemplate(SOLUTIONS_TEMPLATE, {
      list: async () => {
        const { challenges } = await catalog.load();
        return {
          resources: challenges.map((c) => ({
            uri: solutionsUri(c),
            name: slugOf(c),
            title: c.title,
            mimeType: 'text/markdown',
          })),
        };
      },
      complete: {
        slug: async (value) => {
          const { challenges } = await catalog.load();
          return challenges
            .map(slugOf)
            .filter((slug) => slug.includes(value.toLowerCase()))
            .slice(0, 20);
        },
      },
    }),
    {
      title: 'Solutions to one Coding Challenge',
      description: 'All community solutions to one challenge, grouped by programming language.',
      mimeType: 'text/markdown',
      cacheHint: CACHE_HINT,
    },
    async (uri, variables) => {
      try {
        const slug = String(variables['slug'] ?? '');
        const challenge = await findChallenge(slug);
        if (!challenge) throw new ResourceNotFoundError(uri.href, `No challenge named "${slug}".`);
        const table = parseSolutionTable(await fetchText(challenge.rawUrl));
        const text = renderSolutions(challenge, table?.solutions ?? []);
        return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text }] };
      } catch (error) {
        throw toResourceError(error, logger, uri.href);
      }
    },
  );
}
