/** Where the Coding Challenges Shared Solutions index lives. */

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
