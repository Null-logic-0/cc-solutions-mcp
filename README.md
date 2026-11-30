# cc-solutions-mcp

An [MCP](https://modelcontextprotocol.io) server that lets AI coding agents find community solutions to [Coding Challenges](https://codingchallenges.fyi), using the [Shared Solutions](https://github.com/CodingChallengesFYI/SharedSolutions) repository.

Built for the [MCP Server coding challenge](https://codingchallenges.fyi/challenges/challenge-mcp/).

## Tools

| Tool                                  | What it does                                                          | Example input                                       |
| ------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| `CodingChallengesSolutionFinder`      | Finds challenges by full or partial name and links to their solutions | `{ "challenge": "redis" }`                          |
| `CodingChallengesSolutionsByLanguage` | Lists one challenge's solutions in a given language                   | `{ "challenge": "redis server", "language": "Go" }` |
| `hello`                               | Returns `Hello, <name>`, for checking the connection                  | `{ "name": "Luka" }`                                |

Names are matched case-insensitively, and languages accept common aliases (`golang`, `ts`, `node`).

## Requirements

- Node.js 26 or later

## Install

```sh
git clone https://github.com/Null-logic-0/cc-solutions-mcp.git
cd cc-solutions-mcp
npm install
npm run build
```

## Use with Claude Code

```sh
claude mcp add --scope user --transport stdio cc-solutions \
  -- "$(which node)" "$(pwd)/dist/index.js"
claude mcp list   # should show: cc-solutions ... ✔ Connected
```

Then ask Claude something like: _"Show me Go solutions to the Redis server coding challenge."_

Any other MCP client works too: run `node dist/index.js` over stdio.

## Try it with MCP Inspector

```sh
npm run inspect                 # web UI
npx mcp-inspector --cli node src/index.ts --method tools/list
```

## Development

```sh
npm run dev      # run from source
npm test         # unit and integration tests
npm run check    # type check, lint, format check and tests
```

Set `LOG_LEVEL=debug` to see structured logs on stderr.

## How it works

The server reads the Shared Solutions README to find challenges, then each challenge's solutions table to filter by language. Network failures are retried with backoff, and if GitHub is unreachable it falls back to the last list it loaded, marked as stale.

## License

[MIT](LICENSE)
