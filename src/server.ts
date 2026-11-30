import { McpServer } from '@modelcontextprotocol/server';
import type { AppDependencies } from './app.ts';
import { registerChallengePrompts } from './prompts/challenge-prompts.ts';
import { registerChallengeResources } from './resources/challenges.ts';
import { registerHelloTool } from './tools/hello.ts';
import { registerSolutionFinderTool } from './tools/solution-finder.ts';
import { registerSolutionsByLanguageTool } from './tools/solutions-by-language.ts';

export const SERVER_INFO = { name: 'cc-solutions-mcp', version: '1.1.0' } as const;

/**
 * Sent to the client once per connection. With tool search, agents see these instructions
 * (and tool names) before any tool definition, so they decide whether to look here at all.
 */
export const SERVER_INSTRUCTIONS =
  'Finds community-shared solutions to Coding Challenges (codingchallenges.fyi), such as ' +
  '"build your own Redis", "JSON parser" or "wc tool". Use CodingChallengesSolutionFinder ' +
  'when the user asks how others solved a coding challenge, wants example implementations, ' +
  'or asks whether solutions exist. Use CodingChallengesSolutionsByLanguage when they want ' +
  'solutions in a specific programming language. The challenges://index resource lists every ' +
  'challenge. Data comes from the ' +
  'CodingChallengesFYI/SharedSolutions GitHub repository.';
/** Builds one MCP server instance. Cheap: it only registers handlers over shared dependencies. */
export function createServer({ fetchText, catalog, logger }: AppDependencies): McpServer {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {}, resources: {}, prompts: {} },
    instructions: SERVER_INSTRUCTIONS,
  });
  registerHelloTool(server);
  registerSolutionFinderTool(server, catalog, logger);
  registerSolutionsByLanguageTool(server, { catalog, fetchText }, logger);
  registerChallengeResources(server, { catalog, fetchText }, logger);
  registerChallengePrompts(server);
  return server;
}
