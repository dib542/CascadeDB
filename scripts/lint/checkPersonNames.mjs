// Rule 2 — person / bot names. Scans tracked files and, in CI, the PR title,
// the PR body, and the commit messages of the PR's own range (never main
// history). Also runs as a husky commit-msg hook on the message being written.
//
// Code files are scanned comments-only, so a plain identifier is never flagged;
// Markdown, PR text and commit messages are scanned in full.
import { readFileSync } from 'node:fs';
import {
  PERSON_NAMES,
  commentsOnly,
  findPersonNameHits,
  readText,
  reportFailures,
  trackedTextFiles,
} from './denyWords.mjs';

const CODE_EXTENSIONS = ['.ts', '.mts', '.cts', '.js', '.mjs', '.cjs'];

function scannable(file, content) {
  return CODE_EXTENSIONS.some((ext) => file.endsWith(ext)) ? commentsOnly(content) : content;
}

export function collectPersonNameFailures({ paths, prTitle, prBody, commitMessages } = {}) {
  const failures = [];
  const files = paths && paths.length > 0 ? paths : trackedTextFiles();
  for (const file of files) {
    for (const hit of findPersonNameHits(scannable(file, readText(file)))) {
      failures.push({ source: file, ...hit });
    }
  }
  if (prTitle) {
    for (const hit of findPersonNameHits(prTitle)) failures.push({ source: 'PR title', ...hit });
  }
  if (prBody) {
    for (const hit of findPersonNameHits(prBody)) failures.push({ source: 'PR body', ...hit });
  }
  for (const { subject, body } of commitMessages ?? []) {
    for (const hit of findPersonNameHits(body)) {
      failures.push({ source: `commit ${subject}`, ...hit });
    }
  }
  return failures;
}

function main() {
  const args = process.argv.slice(2);
  const commitMsgFlag = args.indexOf('--commit-msg');
  if (commitMsgFlag !== -1) {
    // husky commit-msg hook: the next arg is the commit message file path.
    const content = readFileSync(args[commitMsgFlag + 1], 'utf8');
    const failures = findPersonNameHits(content).map((hit) => ({
      source: 'commit message',
      ...hit,
    }));
    if (reportFailures(PERSON_NAMES, failures)) process.exit(1);
    return;
  }

  const failures = collectPersonNameFailures({
    paths: args,
    prTitle: process.env.PR_TITLE,
    prBody: process.env.PR_BODY,
  });
  if (reportFailures(PERSON_NAMES, failures)) process.exit(1);
  console.log('✓ person-names: none');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
