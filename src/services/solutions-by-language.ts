import { AppError } from '../lib/errors.ts';
import type { ChallengeCatalog } from './challenge-catalog.ts';
import type { Challenge } from './challenge-index.ts';
import { searchChallenges } from './challenge-search.ts';
import type { FetchText } from './http.ts';
import { languagesIn } from './languages.ts';
import { parseSolutionTable, type Solution } from './solution-table.ts';

export type SolutionsLookup =
  | { status: 'challenge_not_found' }
  | { status: 'ambiguous_challenge'; candidates: Challenge[] }
  | {
      status: 'found';
      challenge: Challenge;
      solutions: Solution[];
      availableLanguages: string[];
      skippedRows: number;
    };

export interface LookupResult {
  lookup: SolutionsLookup;
  stale: boolean;
  indexFetchedAt: Date;
}

function resolveChallenge(
  challenges: readonly Challenge[],
  query: string,
): Challenge | Exclude<SolutionsLookup, { status: 'found' }> {
  const matches = searchChallenges(challenges, query);
  const [best] = matches;
  if (!best) return { status: 'challenge_not_found' };
  const tied = matches.filter((m) => m.score === best.score);
  if (tied.length > 1) {
    return { status: 'ambiguous_challenge', candidates: tied.map((m) => m.challenge) };
  }
  return best.challenge;
}

export async function findSolutionsByLanguage(
  { catalog, fetchText }: { catalog: ChallengeCatalog; fetchText: FetchText },
  challengeQuery: string,
  language: string,
): Promise<LookupResult> {
  const snapshot = await catalog.load();
  const context = { stale: snapshot.stale, indexFetchedAt: snapshot.fetchedAt };

  const resolved = resolveChallenge(snapshot.challenges, challengeQuery);
  if ('status' in resolved) return { lookup: resolved, ...context };

  const markdown = await fetchText(resolved.rawUrl);
  const table = parseSolutionTable(markdown);
  if (!table) {
    throw new AppError(
      'UNEXPECTED_FORMAT',
      `The solutions page for "${resolved.title}" has no solutions table this server can read.`,
      { retryable: false, details: { url: resolved.rawUrl, preview: markdown.slice(0, 200) } },
    );
  }

  const wanted = [...languagesIn(language)][0] ?? language.trim().toLowerCase();
  const available = new Set(table.solutions.flatMap((s) => [...languagesIn(s.language)]));

  return {
    lookup: {
      status: 'found',
      challenge: resolved,
      solutions: table.solutions.filter((s) => languagesIn(s.language).has(wanted)),
      availableLanguages: [...available].toSorted(),
      skippedRows: table.skippedRows,
    },
    ...context,
  };
}
