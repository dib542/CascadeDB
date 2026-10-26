// Single source of the deny-word lists and the shared scanning helpers that
// every content check (product-domain, person/bot names, unpadded VERSION)
// builds on. Keeping the lists here means one place to read or change them.
//
// This directory enumerates the banned terms as patterns, so the checks skip
// `scripts/lint/` — otherwise the checker would flag its own rule definitions.
// It is the only path excluded from the content scan; prose exceptions use the
// inline allow markers below.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export const TOOLING_PREFIX = 'scripts/lint/';

const TEXT_EXTENSIONS = [
  '.md',
  '.ts',
  '.mts',
  '.cts',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.yml',
  '.yaml',
  '.txt',
];

/** Tracked text files, minus the lint tooling and the lockfile. */
export function trackedTextFiles(extensions = TEXT_EXTENSIONS) {
  const listed = execSync('git ls-files -z', { encoding: 'utf8' });
  return listed
    .split('\u0000')
    .filter(Boolean)
    .filter(
      (file) =>
        !file.startsWith(TOOLING_PREFIX) &&
        file !== 'package-lock.json' &&
        extensions.some((ext) => file.endsWith(ext)),
    );
}

export function readText(path) {
  return readFileSync(path, 'utf8');
}

// --- Rule 1: product-domain leak ------------------------------------------
// Cascade is context-independent — no consumer's product domain names in the
// store, its docs, or the PR text. Case-insensitive and word-bounded, so
// `sortaria` / `SORTARIA` / `Closetfriend` and `entitySync` / `entity sync` /
// `entity-sync` are all caught, but a product name inside a longer word is not.
// The join-role terms are only flagged in a role or key-suffix context
// (`--supporting`, `role: 'disputing'`) — never as the plain English words;
// the unpadded-version and join-key checks already cover the old key suffix.
export const PRODUCT_DOMAIN = {
  id: 'product-domain',
  regex:
    /\b(?:closetfriend|sortaria|entity[\s_-]?sync|fact[\s_-]?assertion)\b|(?:--|\brole\s*[:=]\s*['"]?)(?:supporting|disputing)\b/i,
  message:
    'Cascade is context-independent: describe the store on its own terms with a neutral example (e.g. USER/ITEM).',
};

// A single prose block may name the example consumer. Mark it inline, with a
// reason, between these HTML-comment markers (invisible in rendered Markdown):
//   <!-- cascade-allow-start: product-domain — <reason> -->
//   ...allowed prose...
//   <!-- cascade-allow-end: product-domain -->
const ALLOW_START = /<!--\s*cascade-allow-start:\s*product-domain\b.*-->/;
const ALLOW_END = /<!--\s*cascade-allow-end:\s*product-domain\s*-->/;

export function stripProductDomainAllowlist(content) {
  let allowed = false;
  return content
    .split('\n')
    .map((line) => {
      if (ALLOW_START.test(line)) {
        allowed = true;
        return '';
      }
      if (ALLOW_END.test(line)) {
        allowed = false;
        return '';
      }
      return allowed ? '' : line;
    })
    .join('\n');
}

// --- Rule 2: person / bot names -------------------------------------------
// No person or bot names anywhere the project speaks for itself. Detection is
// by token, not raw regex: each line is split on camelCase / snake_case /
// kebab-case / punctuation boundaries, so a name glued into an identifier or
// handle is caught — `dex_bot`, `GrokBot`, `RemyReview`, `@remy-bot`.
//
// `index` tokenizes to a single `index` token, never a name. `dex` is a name
// like any other and is flagged on its own in Markdown, PR text, and commit
// messages. It is a common code abbreviation too (`const dex = index;`), but
// that false positive is handled by the comments-only scan of code files, not
// by exempting the token — so the name is never missed in prose.
export const PERSON_NAMES = {
  id: 'person-names',
  message: "No person or bot names; say 'the reviewer' or 'the owner'.",
};

const PERSON_NAME_SET = new Set(['david', 'uhlmann', 'owen', 'remy', 'grok', 'dex']);

/** Split a line into case-preserving word tokens, breaking compound forms. */
function tokenizeLine(line) {
  const spaced = line
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
  return spaced.match(/[A-Za-z0-9]+/g) ?? [];
}

/** Person/bot name hits in `content`, line-numbered, with original casing. */
export function findPersonNameHits(content) {
  const hits = [];
  content.split('\n').forEach((line, index) => {
    const tokens = tokenizeLine(line);
    tokens.forEach((token) => {
      const lower = token.toLowerCase();
      if (PERSON_NAME_SET.has(lower) || lower === 'dexbot') {
        hits.push({ line: index + 1, match: token });
      }
    });
  });
  return hits;
}

/**
 * Blank out everything except `//` and `/* ... *`+`/` comment text, preserving
 * line numbers. The names check uses this on code files so a plain identifier
 * (`const dex = index;`) is never scanned — only comments and Markdown are.
 */
export function commentsOnly(content) {
  const out = [];
  let inBlock = false;
  for (const line of content.split('\n')) {
    let kept = '';
    let i = 0;
    while (i < line.length) {
      if (inBlock) {
        const end = line.indexOf('*/', i);
        if (end === -1) {
          kept += line.slice(i);
          i = line.length;
        } else {
          kept += line.slice(i, end);
          inBlock = false;
          i = end + 2;
        }
      } else {
        const lineComment = line.indexOf('//', i);
        const blockComment = line.indexOf('/*', i);
        if (lineComment !== -1 && (blockComment === -1 || lineComment < blockComment)) {
          kept += ` ${line.slice(lineComment + 2)}`;
          i = line.length;
        } else if (blockComment !== -1) {
          inBlock = true;
          i = blockComment + 2;
        } else {
          i = line.length;
        }
      }
    }
    out.push(kept);
  }
  return out.join('\n');
}

// --- Rule 3: unpadded VERSION ---------------------------------------------
// Version sort keys are 8-digit zero-padded so they order byte-wise. Reject,
// case-insensitively, any `VERSION-` followed by something that is not the
// `{padded}` placeholder, `latest`, or exactly eight digits — so every brace
// placeholder (`{N}`, `{n + 1}`, `{ n }`, `{version}`), a lone letter
// (`VERSION-n`), spaced variants, and any other digit run are caught. A
// `VERSION-${...}` template reference in code starts with `$` and is not
// matched.
export const UNPADDED_VERSION = {
  id: 'unpadded-version',
  regex: /VERSION-(?!\{padded\}|latest\b|\d{8}\b)(?:\{[^}]*\}|[A-Za-z]\b|\d+\b)/i,
  message:
    'versions are 8-digit padded (padVersion / VERSION_SK_PAD_WIDTH): write VERSION-00000002 or VERSION-{padded}.',
};

// Fenced (``` or ~~~) and inline code are NOT exempt: the content scans read
// every line, so a banned term cannot hide in a code block. The only exception
// is the single allowlisted prose block above (the AGENTS Consumers section).

/** Line-numbered matches of `regex` in `content`. */
export function findLineMatches(content, regex) {
  const scan = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : `${regex.flags}g`,
  );
  const hits = [];
  content.split('\n').forEach((line, index) => {
    scan.lastIndex = 0;
    let match;
    while ((match = scan.exec(line)) !== null) {
      hits.push({ line: index + 1, match: match[0], text: line.trim() });
      if (match.index === scan.lastIndex) scan.lastIndex += 1;
    }
  });
  return hits;
}

/** Print failures for one rule and return true when any were found. */
export function reportFailures(rule, failures) {
  if (failures.length === 0) return false;
  console.error(`\n✖ ${rule.id}: ${rule.message}`);
  for (const failure of failures) {
    console.error(`  ${failure.source}:${failure.line}  found "${failure.match}"`);
  }
  return true;
}
