// Rule 1 — product-domain leak. Scans tracked files (minus the single
// allowlisted prose block) and, in CI, the PR title and body. Fails with a
// message that names the fix.
import {
  PRODUCT_DOMAIN,
  findLineMatches,
  readText,
  reportFailures,
  stripProductDomainAllowlist,
  trackedTextFiles,
  type ContentCheckOptions,
  type Failure,
} from './denyWords.ts';

export function collectProductDomainFailures({
  paths,
  prTitle,
  prBody,
}: ContentCheckOptions = {}): Failure[] {
  const failures: Failure[] = [];
  const files = paths && paths.length > 0 ? paths : trackedTextFiles();
  for (const file of files) {
    const content = stripProductDomainAllowlist(readText(file));
    for (const hit of findLineMatches(content, PRODUCT_DOMAIN.regex)) {
      failures.push({ source: file, ...hit });
    }
  }
  if (prTitle) {
    for (const hit of findLineMatches(prTitle, PRODUCT_DOMAIN.regex)) {
      failures.push({ source: 'PR title', ...hit });
    }
  }
  if (prBody) {
    // Fenced and inline code are scanned too — no exemption.
    for (const hit of findLineMatches(prBody, PRODUCT_DOMAIN.regex)) {
      failures.push({ source: 'PR body', ...hit });
    }
  }
  return failures;
}

function main(): void {
  const paths = process.argv.slice(2);
  const failures = collectProductDomainFailures({
    paths,
    prTitle: process.env.PR_TITLE,
    prBody: process.env.PR_BODY,
  });
  if (reportFailures(PRODUCT_DOMAIN, failures)) process.exit(1);
  console.log('\u2713 product-domain: no leaks');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
