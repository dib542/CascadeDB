// Runner for the content checks, invoked by `npm run lint` after ESLint, so the
// same command runs locally and in the CI "Format, lint, typecheck, test" job.
// It always scans tracked files; in CI it also scans the PR title and body
// (PR_TITLE / PR_BODY from the GitHub event payload) and, for the names check,
// the commit messages of the PR's own range (PR_BASE_SHA..PR_HEAD_SHA) — never
// main history.
import { execSync } from 'node:child_process';
import { PERSON_NAMES, PRODUCT_DOMAIN, UNPADDED_VERSION, reportFailures } from './denyWords.mjs';
import { collectProductDomainFailures } from './checkProductDomain.mjs';
import { collectPersonNameFailures } from './checkPersonNames.mjs';
import { collectUnpaddedVersionFailures } from './checkUnpaddedVersion.mjs';

const prTitle = process.env.PR_TITLE;
const prBody = process.env.PR_BODY;

function commitMessagesInRange() {
  const base = process.env.PR_BASE_SHA;
  const head = process.env.PR_HEAD_SHA;
  if (!base || !head) return [];
  const raw = execSync(`git log --no-merges --format=%H%x1f%s%x1f%B%x1e ${base}..${head}`, {
    encoding: 'utf8',
  });
  return raw
    .split('\u001e')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [, subject, body] = entry.split('\u001f');
      return { subject: subject ?? '', body: body ?? '' };
    });
}

let failed = false;
failed =
  reportFailures(PRODUCT_DOMAIN, collectProductDomainFailures({ prTitle, prBody })) || failed;
failed =
  reportFailures(
    PERSON_NAMES,
    collectPersonNameFailures({ prTitle, prBody, commitMessages: commitMessagesInRange() }),
  ) || failed;
failed =
  reportFailures(UNPADDED_VERSION, collectUnpaddedVersionFailures({ prTitle, prBody })) || failed;

if (failed) {
  console.error('\nContent checks failed.');
  process.exit(1);
}
console.log('Content checks passed.');
