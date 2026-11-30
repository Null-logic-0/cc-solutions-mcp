/** Where the Coding Challenges Shared Solutions index lives, and how to fetch it. */

export const REPOSITORY = {
  owner: 'CodingChallengesFYI',
  name: 'SharedSolutions',
  branch: 'main',
} as const;

const { owner, name, branch } = REPOSITORY;

/** Base for human-readable links (GitHub's HTML view). */
export const HTML_BASE_URL = `https://github.com/${owner}/${name}/blob/${branch}/`;

/** Base for raw file contents (plain text, no GitHub UI). */
export const RAW_BASE_URL = `https://raw.githubusercontent.com/${owner}/${name}/${branch}/`;

export const README_URL = new URL('README.md', RAW_BASE_URL).href;

const FETCH_TIMEOUT_MS = 10_000;

export type FetchText = (url: string) => Promise<string>;

/** Fetches a URL as text. Step 4 replaces the generic errors with a proper error taxonomy. */
export const fetchText: FetchText = async (url) => {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'cc-solutions-mcp' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`GET ${url} failed: HTTP ${response.status}`);
  }
  return response.text();
};
