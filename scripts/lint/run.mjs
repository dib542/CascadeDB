// Runner for the content checks, invoked by `npm run lint` after ESLint, so the
// same command runs locally and in the CI "Format, lint, typecheck, test" job.
// It always scans tracked files; in CI it also scans the PR title and body
// (PR_TITLE / PR_BODY from the GitHub event payload).
import { PRODUCT_DOMAIN, UNPADDED_VERSION, reportFailures } from './denyWords.mjs';
import { collectProductDomainFailures } from './checkProductDomain.mjs';
import { collectUnpaddedVersionFailures } from './checkUnpaddedVersion.mjs';

const prTitle = process.env.PR_TITLE;
const prBody = process.env.PR_BODY;

let failed = false;
failed =
  reportFailures(PRODUCT_DOMAIN, collectProductDomainFailures({ prTitle, prBody })) || failed;
failed =
  reportFailures(UNPADDED_VERSION, collectUnpaddedVersionFailures({ prTitle, prBody })) || failed;

if (failed) {
  console.error('\nContent checks failed.');
  process.exit(1);
}
console.log('Content checks passed.');
