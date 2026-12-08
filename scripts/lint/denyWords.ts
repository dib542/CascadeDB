// Single source of the deny-word lists and the shared scanning helpers that
// every content check (product-domain, unpadded VERSION) builds on. Keeping the
// lists here means one place to read or change them.
//
// This directory enumerates the banned terms as patterns, so the checks skip
// `scripts/lint/` — otherwise the checker would flag its own rule definitions.
// It is the only path excluded from the content scan; prose exceptions use the
// inline allow markers below.
//
// Runs under plain `node` on Node 24 type stripping, like every script here.
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export type Rule = { id: string; regex: RegExp; message: string };
export type LineMatch = { line: number; match: string; text: string };
export type Failure = { source: string; line: number; match: string; text?: string };

/** Inputs shared by every content check: tracked paths, plus the PR title/body. */
export type ContentCheckOptions = {
  paths?: string[] | undefined;
  prTitle?: string | undefined;
  prBody?: string | undefined;
};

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
export function trackedTextFiles(extensions: readonly string[] = TEXT_EXTENSIONS): string[] {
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

export function readText(path: string): string {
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
export const PRODUCT_DOMAIN: Rule = {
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

export function stripProductDomainAllowlist(content: string): string {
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

// --- Rule 2: unpadded VERSION ---------------------------------------------
// Version sort keys are 8-digit zero-padded so they order byte-wise. Reject,
// case-insensitively, any `VERSION-` followed by something that is not the
// `{padded}` placeholder, `latest`, or exactly eight digits — so every brace
// placeholder (`{N}`, `{n + 1}`, `{ n }`, `{version}`), a lone letter
// (`VERSION-n`), spaced variants, and any other digit run are caught. A
// `VERSION-${...}` template reference in code starts with `$` and is not
// matched.
export const UNPADDED_VERSION: Rule = {
  id: 'unpadded-version',
  regex: /VERSION-(?!\{padded\}|latest\b|\d{8}\b)(?:\{[^}]*\}|[A-Za-z]\b|\d+\b)/i,
  message:
    'versions are 8-digit padded (padVersion / VERSION_SK_PAD_WIDTH): write VERSION-00000002 or VERSION-{padded}.',
};

// Fenced (``` or ~~~) and inline code are NOT exempt: the content scans read
// every line, so a banned term cannot hide in a code block. The only exception
// is the single allowlisted prose block above (the AGENTS Consumers section).

/** Line-numbered matches of `regex` in `content`. */
export function findLineMatches(content: string, regex: RegExp): LineMatch[] {
  const scan = new RegExp(
    regex.source,
    regex.flags.includes('g') ? regex.flags : `${regex.flags}g`,
  );
  const hits: LineMatch[] = [];
  content.split('\n').forEach((line, index) => {
    scan.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = scan.exec(line)) !== null) {
      hits.push({ line: index + 1, match: match[0], text: line.trim() });
      if (match.index === scan.lastIndex) scan.lastIndex += 1;
    }
  });
  return hits;
}

/** Print failures for one rule and return true when any were found. */
export function reportFailures(
  rule: { id: string; message: string },
  failures: Failure[],
): boolean {
  if (failures.length === 0) return false;
  console.error(`\n\u2716 ${rule.id}: ${rule.message}`);
  for (const failure of failures) {
    console.error(`  ${failure.source}:${failure.line}  found "${failure.match}"`);
  }
  return true;
}
