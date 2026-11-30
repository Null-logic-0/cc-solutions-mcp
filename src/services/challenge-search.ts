import type { Challenge } from './challenge-index.ts';

export interface ChallengeMatch {
  challenge: Challenge;
  score: number;
}

const BOILERPLATE_PREFIX = /^build (?:your|you) own /;

/**
 * Normalizes text for comparison: lowercase, accents removed, punctuation turned into
 * spaces, whitespace collapsed, and the "build your own" prefix dropped.
 * "Build Your Own HTTP(S) Load-Tester" -> "http s load tester"
 */
export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(BOILERPLATE_PREFIX, '');
}

/** Scores how well a query matches a challenge name. 0 means no match. */
function score(name: string, query: string): number {
  if (name === query) return 100;
  if (name.startsWith(query)) return 75;
  if (name.includes(query)) return 50;

  const nameTokens = name.split(' ');
  const queryTokens = query.split(' ');
  const everyTokenFound = queryTokens.every((q) => nameTokens.some((n) => n.startsWith(q)));
  return everyTokenFound ? 25 : 0;
}

/**
 * Finds challenges matching a full or partial, case-insensitive name.
 * Results are sorted best match first, then alphabetically.
 */
export function searchChallenges(
  challenges: readonly Challenge[],
  query: string,
  limit = 10,
): ChallengeMatch[] {
  const normalizedQuery = normalize(query);
  if (normalizedQuery === '') return [];

  return challenges
    .map((challenge) => ({ challenge, score: score(normalize(challenge.title), normalizedQuery) }))
    .filter((match) => match.score > 0)
    .toSorted((a, b) => b.score - a.score || a.challenge.title.localeCompare(b.challenge.title))
    .slice(0, limit);
}
