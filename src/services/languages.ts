/**
 * Language normalization for the free-text "Language" column of the Shared Solutions tables.
 * The vocabulary below comes from surveying every real value (54 spellings across 653 rows),
 * e.g. "Golang/React", "NodeJS(Typescript)", "C++ 17", "Lua (with LÖVE2D)".
 */

/** Alternative spellings, mapped to one canonical lowercase name. */
const ALIASES: Readonly<Record<string, string>> = {
  golang: 'go',
  ts: 'typescript',
  js: 'javascript',
  cpp: 'c++',
  csharp: 'c#',
  py: 'python',
  python3: 'python',
  rb: 'ruby',
  kt: 'kotlin',
  sh: 'bash',
};

/** Runtimes that are not languages themselves but imply one when no language is named ("NodeJS"). */
const IMPLIES: Readonly<Record<string, string>> = {
  node: 'javascript',
  nodejs: 'javascript',
  'node.js': 'javascript',
  p5js: 'javascript',
  'p5.js': 'javascript',
};

/** Frameworks, tools and filler words that appear in the column but are not languages. */
const NOT_LANGUAGES = new Set([
  'with',
  'and',
  'react',
  'svelte',
  'angular',
  'nestjs',
  'htmx',
  'openui5',
  'love2d',
  'gnucobol',
]);

/** Display names where simple capitalization gets it wrong. */
const DISPLAY: Readonly<Record<string, string>> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  php: 'PHP',
  ocaml: 'OCaml',
  sml: 'SML',
  html: 'HTML',
  css: 'CSS',
  cobol: 'COBOL',
  odin: 'Odin',
};

function tokenize(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[\s/,():&;]+/)
    .filter((token) => /[a-z]/.test(token));
}

export function languagesIn(text: string): Set<string> {
  const explicit = new Set<string>();
  const implied = new Set<string>();
  for (const token of tokenize(text)) {
    const impliedLanguage = IMPLIES[token];
    if (impliedLanguage) implied.add(impliedLanguage);
    else if (!NOT_LANGUAGES.has(token)) explicit.add(ALIASES[token] ?? token);
  }
  return explicit.size > 0 ? explicit : implied;
}

export function displayLanguage(canonical: string): string {
  return DISPLAY[canonical] ?? canonical.charAt(0).toUpperCase() + canonical.slice(1);
}
