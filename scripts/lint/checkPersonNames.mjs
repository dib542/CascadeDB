// Rule 2 — person / bot names. Scans tracked files and, in CI, the PR title,
// the PR body, and the commit messages of the PR's own range (never main
// history). Also runs as a husky commit-msg hook on the message being written.
import { readFileSync } from 'node:fs';
import {
  PERSON_NAMES,
  findLineMatches,
  readText,
  reportFailures,
  trackedTextFiles,
} from './denyWords.mjs';

export function collectPersonNameFailures({ paths, prTitle, prBody, commitMessages } = {}) {
  const failures = [];
  const files = paths && paths.length > 0 ? paths : trackedTextFiles();
  for (const file of files) {
    for (const hit of findLineMatches(readText(file), PERSON_NAMES.regex)) {
      failures.push({ source: file, ...hit });
    }
  }
  if (prTitle) {
    for (const hit of findLineMatches(prTitle, PERSON_NAMES.regex)) {
      failures.push({ source: 'PR title', ...hit });
    }
  }
  if (prBody) {
    // Fenced and inline code are scanned too — no exemption.
    for (const hit of findLineMatches(prBody, PERSON_NAMES.regex)) {
      failures.push({ source: 'PR body', ...hit });
    }
  }
  for (const { subject, body } of commitMessages ?? []) {
    for (const hit of findLineMatches(body, PERSON_NAMES.regex)) {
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
    const messageFile = args[commitMsgFlag + 1];
    const content = readFileSync(messageFile, 'utf8');
    const failures = findLineMatches(content, PERSON_NAMES.regex).map((hit) => ({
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
