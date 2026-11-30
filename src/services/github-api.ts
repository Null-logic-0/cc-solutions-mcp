import * as z from 'zod/v4';
import { AppError } from '../lib/errors.ts';
import type { FetchText } from './http.ts';
import { REPOSITORY } from './shared-solutions.ts';

const { owner, name, branch } = REPOSITORY;

/** GitHub REST API: list the files in the repository's Solutions/ folder. */
export const SOLUTIONS_DIRECTORY_URL = `https://api.github.com/repos/${owner}/${name}/contents/Solutions?ref=${branch}`;

/** Only the fields we use. Zod ignores the rest, so new API fields don't break us. */
const contentsSchema = z.array(z.object({ name: z.string(), path: z.string(), type: z.string() }));

const SOLUTION_PAGE = /^Solutions\/[\w.-]+\.md$/;

/**
 * Lists every solutions page in the repository, including pages the README forgot to link.
 * With a token, GitHub allows 5,000 requests per hour instead of 60, and 304 revalidations
 * stop counting against the limit.
 */
export async function listSolutionPages(fetchText: FetchText, token?: string): Promise<string[]> {
  const body = await fetchText(SOLUTIONS_DIRECTORY_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
  });

  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch (error) {
    throw new AppError('INVALID_RESPONSE', 'The GitHub API returned malformed JSON.', {
      retryable: false,
      details: { url: SOLUTIONS_DIRECTORY_URL, preview: body.slice(0, 200) },
      cause: error,
    });
  }

  const parsed = contentsSchema.safeParse(json);
  if (!parsed.success) {
    throw new AppError('INVALID_RESPONSE', 'The GitHub API response had an unexpected shape.', {
      retryable: false,
      details: { url: SOLUTIONS_DIRECTORY_URL, issues: parsed.error.issues.slice(0, 3) },
    });
  }

  return parsed.data
    .filter((entry) => entry.type === 'file' && SOLUTION_PAGE.test(entry.path))
    .map((entry) => entry.path);
}

/** "Solutions/challenge-dns-forwarder.md" -> "Build your own Dns Forwarder" (README-style title). */
export function titleFromPath(path: string): string {
  const words = path
    .replace(/^Solutions\//, '')
    .replace(/\.md$/, '')
    .replace(/^challenge-/, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1));
  return `Build your own ${words.join(' ')}`;
}
