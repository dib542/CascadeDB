// Rule 3 — unpadded VERSION. Scans Markdown and TypeScript source (where the
// doc prose and comments live); code uses `versionSortKey` / `VERSION-${...}`
// templates, never a bare literal. Its error names the fix.
import {
  UNPADDED_VERSION,
  findLineMatches,
  readText,
  reportFailures,
  trackedTextFiles,
} from './denyWords.mjs';

const EXTENSIONS = ['.md', '.ts', '.mts', '.cts'];

export function collectUnpaddedVersionFailures({ paths, prTitle, prBody } = {}) {
  const failures = [];
  const files = paths && paths.length > 0 ? paths : trackedTextFiles(EXTENSIONS);
  for (const file of files) {
    for (const hit of findLineMatches(readText(file), UNPADDED_VERSION.regex)) {
      failures.push({ source: file, ...hit });
    }
  }
  if (prTitle) {
    for (const hit of findLineMatches(prTitle, UNPADDED_VERSION.regex)) {
      failures.push({ source: 'PR title', ...hit });
    }
  }
  if (prBody) {
    for (const hit of findLineMatches(prBody, UNPADDED_VERSION.regex)) {
      failures.push({ source: 'PR body', ...hit });
    }
  }
  return failures;
}

function main() {
  const failures = collectUnpaddedVersionFailures({ paths: process.argv.slice(2) });
  if (reportFailures(UNPADDED_VERSION, failures)) process.exit(1);
  console.log('✓ unpadded-version: none');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
