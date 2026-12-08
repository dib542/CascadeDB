// Proof that fenced (``` / ~~~) and inline code are NOT exempt from the content
// checks. This file lives under scripts/lint/, the one path the file scan skips,
// so its own sample strings do not trip the check it is testing.
import { describe, expect, it } from 'vitest';
import { collectProductDomainFailures } from './checkProductDomain.ts';
import { PRODUCT_DOMAIN } from './denyWords.ts';

describe('content checks scan fenced and inline code', () => {
  it('flags a product name inside a ~~~ fence and reports the fix', () => {
    const prBody = ['~~~', 'Sortaria', '~~~'].join('\n');
    const failures = collectProductDomainFailures({ prBody });
    expect(failures.map((failure) => failure.match)).toContain('Sortaria');
    expect(PRODUCT_DOMAIN.message).toMatch(/context-independent/);
  });

  it('flags a product name inside an inline code span', () => {
    const prBody = 'see the store named `Sortaria` here';
    expect(collectProductDomainFailures({ prBody }).length).toBeGreaterThan(0);
  });
});
