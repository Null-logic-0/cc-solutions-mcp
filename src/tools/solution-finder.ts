import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { parseChallengeIndex } from '../services/challenge-index.ts';
import { searchChallenges, type ChallengeMatch } from '../services/challenge-search.ts';
import { README_URL, type FetchText } from '../services/shared-solutions.ts';

export const TOOL_NAME = 'CodingChallengesSolutionFinder';

const inputSchema = z.object({
  challenge: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .describe('Full or partial Coding Challenge name, e.g. "redis", "json parser" or "load bal"'),
});

const outputSchema = z.object({
  query: z.string(),
  matches: z.array(
    z.object({
      title: z.string(),
      url: z.string().describe('GitHub page listing the shared solutions'),
      rawUrl: z.string().describe('Raw Markdown of that page'),
    }),
  ),
});

type FinderOutput = z.infer<typeof outputSchema>;

function formatText(output: FinderOutput): string {
  if (output.matches.length === 0) {
    return `No Coding Challenge matching "${output.query}" is listed in the Shared Solutions repository.`;
  }
  const lines = output.matches.map((m, i) => `${i + 1}. ${m.title}: ${m.url}`);
  return [`Shared solutions for "${output.query}":`, ...lines].join('\n');
}

function toOutput(query: string, matches: ChallengeMatch[]): FinderOutput {
  return {
    query,
    matches: matches.map(({ challenge: { title, url, rawUrl } }) => ({ title, url, rawUrl })),
  };
}

export function registerSolutionFinderTool(server: McpServer, fetchText: FetchText): void {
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
      const markdown = await fetchText(README_URL);
      const challenges = parseChallengeIndex(markdown);

      if (challenges.length === 0) {
        return {
          content: [{ type: 'text', text: 'The Shared Solutions README had no challenge list.' }],
          isError: true,
        };
      }

      const output = toOutput(challenge, searchChallenges(challenges, challenge));
      return {
        content: [{ type: 'text', text: formatText(output) }],
        structuredContent: output,
      };
    },
  );
}
