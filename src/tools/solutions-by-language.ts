import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Logger } from '../lib/logger.ts';
import { toToolError } from '../lib/tool-errors.ts';
import type { ChallengeCatalog } from '../services/challenge-catalog.ts';
import type { FetchText } from '../services/http.ts';
import { displayLanguage, languagesIn } from '../services/languages.ts';
import { findSolutionsByLanguage, type LookupResult } from '../services/solutions-by-language.ts';

export const TOOL_NAME = 'CodingChallengesSolutionsByLanguage';

const MAX_SOLUTIONS = 50;

const inputSchema = z.object({
  challenge: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .describe('Full or partial Coding Challenge name, e.g. "redis server", "wc" or "json parser"'),
  language: z
    .string()
    .trim()
    .min(1)
    .max(40)
    .refine((value) => languagesIn(value).size <= 1, {
      message: 'Ask for one language at a time, e.g. "Go" or "TypeScript"',
    })
    .describe(
      'Programming language, e.g. "Go", "Python", "TypeScript", "C++". Aliases like "golang" or "ts" work.',
    ),
});

export const outputSchema = z.object({
  status: z
    .enum(['found', 'ambiguous_challenge', 'challenge_not_found'])
    .describe('"ambiguous_challenge": retry with one of the candidate titles'),
  language: z.string().describe('The requested language, normalized'),
  challenge: z.object({ title: z.string(), url: z.string() }).optional(),
  solutions: z.array(
    z.object({
      name: z.string(),
      url: z.string(),
      language: z.string().describe('Language cell as written by the author'),
      author: z.string(),
      authorUrl: z.string().optional(),
    }),
  ),
  totalSolutions: z.number().describe('Matches before the response limit was applied'),
  availableLanguages: z.array(z.string()).describe('Languages with solutions for this challenge'),
  candidates: z.array(z.string()).describe('Challenge titles, when the name was ambiguous'),
  stale: z.boolean(),
  indexFetchedAt: z.string(),
});

type Output = z.infer<typeof outputSchema>;

function toOutput(language: string, { lookup, stale, indexFetchedAt }: LookupResult): Output {
  const base: Output = {
    status: lookup.status,
    language: displayLanguage([...languagesIn(language)][0] ?? language.toLowerCase()),
    solutions: [],
    totalSolutions: 0,
    availableLanguages: [],
    candidates: [],
    stale,
    indexFetchedAt: indexFetchedAt.toISOString(),
  };
  if (lookup.status === 'ambiguous_challenge') {
    return { ...base, candidates: lookup.candidates.map((c) => c.title) };
  }
  if (lookup.status === 'challenge_not_found') return base;
  return {
    ...base,
    challenge: { title: lookup.challenge.title, url: lookup.challenge.url },
    solutions: lookup.solutions.slice(0, MAX_SOLUTIONS).map((s) => ({
      name: s.name,
      url: s.url,
      language: s.language,
      author: s.author,
      ...(s.authorUrl && { authorUrl: s.authorUrl }),
    })),
    totalSolutions: lookup.solutions.length,
    availableLanguages: lookup.availableLanguages.map(displayLanguage),
  };
}

function formatText(challengeQuery: string, output: Output): string {
  const staleNote = output.stale
    ? `\n\nNote: GitHub could not be reached, so the challenge list is from ${output.indexFetchedAt}.`
    : '';
  switch (output.status) {
    case 'challenge_not_found':
      return `No Coding Challenge matching "${challengeQuery}" is listed in the Shared Solutions repository.${staleNote}`;
    case 'ambiguous_challenge':
      return (
        `"${challengeQuery}" matches several challenges: ${output.candidates.join('; ')}. ` +
        `Call again with one of these titles.${staleNote}`
      );
    case 'found': {
      const title = output.challenge?.title ?? challengeQuery;
      if (output.totalSolutions === 0) {
        const available = output.availableLanguages.join(', ') || 'none';
        return `No ${output.language} solutions are listed for "${title}". Languages with solutions: ${available}.${staleNote}`;
      }
      const lines = output.solutions.map(
        (s, i) => `${i + 1}. ${s.name} by ${s.author} (${s.language}): ${s.url}`,
      );
      const more =
        output.totalSolutions > output.solutions.length
          ? `\n…and ${output.totalSolutions - output.solutions.length} more on ${output.challenge?.url ?? 'the solutions page'}`
          : '';
      return (
        [`${output.language} solutions for "${title}" (${output.totalSolutions}):`, ...lines].join(
          '\n',
        ) +
        more +
        staleNote
      );
    }
    default: {
      // Exhaustiveness check: adding a status without handling it here is a compile error.
      const unhandled: never = output.status;
      return unhandled;
    }
  }
}

export function registerSolutionsByLanguageTool(
  server: McpServer,
  deps: { catalog: ChallengeCatalog; fetchText: FetchText },
  logger: Logger,
): void {
  server.registerTool(
    TOOL_NAME,
    {
      title: 'Coding Challenges solutions by language',
      description:
        'Lists community-shared solutions to one Coding Challenge (codingchallenges.fyi) written in ' +
        'a given programming language, with links to each repository. Use it when the user wants ' +
        'to see how others built a specific challenge in a specific language.',
      inputSchema,
      outputSchema,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ challenge, language }) => {
      try {
        const result = await findSolutionsByLanguage(deps, challenge, language);
        if (result.lookup.status === 'found' && result.lookup.skippedRows > 0) {
          logger.warn('solutions.rows_skipped', {
            challenge: result.lookup.challenge.path,
            skippedRows: result.lookup.skippedRows,
          });
        }
        const output = toOutput(language, result);
        return {
          content: [{ type: 'text', text: formatText(challenge, output) }],
          structuredContent: output,
        };
      } catch (error) {
        return toToolError(error, logger, { tool: TOOL_NAME, challenge, language });
      }
    },
  );
}
