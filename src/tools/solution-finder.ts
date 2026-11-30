import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Logger } from '../lib/logger.ts';
import { toToolError } from '../lib/tool-errors.ts';
import type { ChallengeCatalog } from '../services/challenge-catalog.ts';
import { searchChallenges, type ChallengeMatch } from '../services/challenge-search.ts';

export const TOOL_NAME = 'CodingChallengesSolutionFinder';

const inputSchema = z.object({
  challenge: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .describe('Full or partial Coding Challenge name, e.g. "redis", "json parser" or "load bal"'),
});

export const outputSchema = z.object({
  query: z.string(),
  matches: z.array(
    z.object({
      title: z.string(),
      url: z.string().describe('GitHub page listing the shared solutions'),
      rawUrl: z.string().describe('Raw Markdown of that page'),
    }),
  ),
  stale: z
    .boolean()
    .describe('True if GitHub was unreachable and an older copy of the index was used'),
  indexFetchedAt: z.string().describe('When the challenge index was fetched (ISO 8601)'),
});

type FinderOutput = z.infer<typeof outputSchema>;

function formatText(output: FinderOutput): string {
  const staleNote = output.stale
    ? `\n\nNote: GitHub could not be reached, so these results come from a copy fetched at ${output.indexFetchedAt}.`
    : '';
  if (output.matches.length === 0) {
    return `No Coding Challenge matching "${output.query}" is listed in the Shared Solutions repository.${staleNote}`;
  }
  const lines = output.matches.map((m, i) => `${i + 1}. ${m.title}: ${m.url}`);
  return [`Shared solutions for "${output.query}":`, ...lines].join('\n') + staleNote;
}

function toMatches(matches: ChallengeMatch[]): FinderOutput['matches'] {
  return matches.map(({ challenge: { title, url, rawUrl } }) => ({ title, url, rawUrl }));
}

export function registerSolutionFinderTool(
  server: McpServer,
  catalog: ChallengeCatalog,
  logger: Logger,
): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: 'Coding Challenges solution finder',
      description:
        'Finds Coding Challenges (codingchallenges.fyi) by full or partial name and returns links to ' +
        'their community-shared solutions. Use it when the user asks for existing solutions to a ' +
        'coding challenge, or wants to see how others built one.',
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ challenge }) => {
      try {
        const snapshot = await catalog.load();
        const output: FinderOutput = {
          query: challenge,
          matches: toMatches(searchChallenges(snapshot.challenges, challenge)),
          stale: snapshot.stale,
          indexFetchedAt: snapshot.fetchedAt.toISOString(),
        };
        return { content: [{ type: 'text', text: formatText(output) }], structuredContent: output };
      } catch (error) {
        return toToolError(error, logger, { tool: TOOL_NAME, query: challenge });
      }
    },
  );
}
