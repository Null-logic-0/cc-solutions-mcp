import type { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';

const challenge = z
  .string()
  .trim()
  .min(2)
  .max(100)
  .describe('Coding Challenge name, e.g. "redis server"');
const language = z.string().trim().min(1).max(40).describe('Programming language, e.g. "Go"');

const userMessage = (text: string) => ({
  messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }],
});

/** Prompts are templates the user picks (slash commands in Claude Code), not something the model calls. */
export function registerChallengePrompts(server: McpServer): void {
  server.registerPrompt(
    'find-solutions',
    {
      title: 'Find community solutions',
      description: 'Find and summarize community solutions to a Coding Challenge.',
      argsSchema: z.object({ challenge, language: language.optional() }),
    },
    ({ challenge: name, language: lang }) =>
      userMessage(
        lang
          ? `Find community solutions to the Coding Challenge "${name}" written in ${lang}, using CodingChallengesSolutionsByLanguage. ` +
              'List them with links, then summarize the main approaches they take.'
          : `Find community solutions to the Coding Challenge "${name}", using CodingChallengesSolutionFinder. ` +
              'Show the links and say which languages have the most solutions.',
      ),
  );

  server.registerPrompt(
    'compare-with-community',
    {
      title: 'Compare my solution with the community',
      description:
        'Compare the implementation in this workspace with community solutions to the same challenge.',
      argsSchema: z.object({ challenge, language }),
    },
    ({ challenge: name, language: lang }) =>
      userMessage(
        `I'm building the Coding Challenge "${name}" in ${lang}. Use CodingChallengesSolutionsByLanguage ` +
          'to find community solutions, read two or three of them, and compare their design with my ' +
          'implementation in this workspace: structure, data structures, error handling and tests. ' +
          'Tell me what I could learn from them, and where my approach is already stronger.',
      ),
  );
}
