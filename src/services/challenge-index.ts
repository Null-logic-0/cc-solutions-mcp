import { HTML_BASE_URL, RAW_BASE_URL } from './shared-solutions.ts';

export interface Challenge {
  /** Title as written in the README, e.g. "Build your own MCP Server". */
  title: string;
  /** Repository-relative path, e.g. "Solutions/challenge-redis.md". */
  path: string;
  /** Link for humans (GitHub HTML view). */
  url: string;
  /** Link for programs (raw Markdown). Used in Step 6. */
  rawUrl: string;
}

/**
 * Matches one table-of-contents entry: `- [Title](Solutions/challenge-x.md)`.
 * Anchored at both ends so links inside prose ("Join the [Discord](...)") never match.
 */
const TOC_ENTRY = /^\s*[-*+]\s+\[(?<title>[^\]]+)\]\((?<path>Solutions\/[\w.-]+\.md)\)\s*$/;

/** Extracts every challenge listed in the Shared Solutions README. Pure: no I/O. */
export function parseChallengeIndex(markdown: string): Challenge[] {
  const challenges: Challenge[] = [];
  const seenPaths = new Set<string>();

  for (const line of markdown.split(/\r?\n/)) {
    const groups = TOC_ENTRY.exec(line)?.groups;
    const title = groups?.['title']?.trim();
    const path = groups?.['path'];
    if (!title || !path || seenPaths.has(path)) continue;

    seenPaths.add(path);
    challenges.push({
      title,
      path,
      url: new URL(path, HTML_BASE_URL).href,
      rawUrl: new URL(path, RAW_BASE_URL).href,
    });
  }

  return challenges;
}
