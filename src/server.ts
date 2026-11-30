import { McpServer } from '@modelcontextprotocol/server';
import type { Logger } from './lib/logger.ts';
import { createChallengeCatalog } from './services/challenge-catalog.ts';
import type { FetchText } from './services/http.ts';
import { registerHelloTool } from './tools/hello.ts';
import { registerSolutionFinderTool } from './tools/solution-finder.ts';
import { registerSolutionsByLanguageTool } from './tools/solutions-by-language.ts';

export const SERVER_INFO = { name: 'cc-solutions-mcp', version: '0.4.0' } as const;

/**
 * Sent to the client once per connection. With tool search, agents see these instructions
 * (and tool names) before any tool definition, so they decide whether to look here at all.
 */
export const SERVER_INSTRUCTIONS =
  'Finds community-shared solutions to Coding Challenges (codingchallenges.fyi), such as ' +
  '"build your own Redis", "JSON parser" or "wc tool". Use CodingChallengesSolutionFinder ' +
  'when the user asks how others solved a coding challenge, wants example implementations, ' +
  'or asks whether solutions exist. Use CodingChallengesSolutionsByLanguage when they want ' +
  'solutions in a specific programming language. Data comes from the ' +
  'CodingChallengesFYI/SharedSolutions GitHub repository.';
export interface ServerDependencies {
  fetchText: FetchText;
  logger: Logger;
}

export function createServer({ fetchText, logger }: ServerDependencies): McpServer {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {} },
    instructions: SERVER_INSTRUCTIONS,
  });
  const catalog = createChallengeCatalog({ fetchText, logger });
  registerHelloTool(server);
  registerSolutionFinderTool(server, catalog, logger);
  registerSolutionsByLanguageTool(server, { catalog, fetchText }, logger);
  return server;
}
