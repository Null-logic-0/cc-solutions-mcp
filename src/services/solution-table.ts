/** Parses the solutions table on a Shared Solutions challenge page. Pure: no I/O. */

export interface Solution {
  name: string;
  url: string;
  language: string;
  author: string;
  authorUrl: string | undefined;
}

export interface SolutionTable {
  solutions: Solution[];
  skippedRows: number;
}

const LINK = /\[(?<text>[^\]]+)\]\((?<url>[^)\s]+)\)/;
const SEPARATOR_ROW = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** Splits "| a | b \| c |" into ["a", "b | c"]: pipes escaped with a backslash stay in the cell. */
function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** Accepts only absolute http(s) URLs: these are links an agent may open. */
function safeUrl(candidate: string | undefined): string | undefined {
  if (candidate === undefined || !URL.canParse(candidate)) return undefined;
  const url = new URL(candidate);
  return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
}

/**
 * Finds the first Markdown table whose header has "Solution" and "Language" columns and reads
 * its rows. Columns are located by header name, so their order doesn't matter.
 * Returns undefined when the page has no such table.
 */
export function parseSolutionTable(markdown: string): SolutionTable | undefined {
  const lines = markdown.split(/\r?\n/);

  for (let i = 0; i < lines.length - 1; i++) {
    const header = splitRow(lines[i] ?? '').map((cell) => cell.toLowerCase());
    const solutionColumn = header.indexOf('solution');
    const languageColumn = header.indexOf('language');
    const authorColumn = header.indexOf('author');
    if (solutionColumn === -1 || languageColumn === -1) continue;
    if (!SEPARATOR_ROW.test(lines[i + 1] ?? '')) continue;

    const table: SolutionTable = { solutions: [], skippedRows: 0 };
    for (const line of lines.slice(i + 2)) {
      if (!line.trim().startsWith('|')) break; // the table ends at the first non-table line
      const cells = splitRow(line);
      const solutionLink = LINK.exec(cells[solutionColumn] ?? '')?.groups;
      const url = safeUrl(solutionLink?.['url']);
      if (!solutionLink || !url) {
        table.skippedRows++;
        continue;
      }
      const authorCell = authorColumn === -1 ? '' : (cells[authorColumn] ?? '');
      const authorLink = LINK.exec(authorCell)?.groups;
      table.solutions.push({
        name: solutionLink['text']?.trim() ?? url,
        url,
        language: cells[languageColumn] ?? '',
        author: authorLink?.['text']?.trim() ?? authorCell,
        authorUrl: safeUrl(authorLink?.['url']),
      });
    }
    return table;
  }

  return undefined;
}
