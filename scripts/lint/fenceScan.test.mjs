// Proof that fenced (``` / ~~~) and inline code are NOT exempt from the content
// checks. This file lives under scripts/lint/, the one path the file scan skips,
// so its own sample strings do not trip the checks it is testing.
import { describe, expect, it } from 'vitest';
import { collectPersonNameFailures } from './checkPersonNames.mjs';
import { collectProductDomainFailures } from './checkProductDomain.mjs';
import { PERSON_NAMES, PRODUCT_DOMAIN } from './denyWords.mjs';

describe('content checks scan fenced and inline code', () => {
  it('flags a person name inside a ``` fence and reports the fix', () => {
    const prBody = ['Proof:', '```', 'reviewed by David', '```'].join('\n');
    const failures = collectPersonNameFailures({ prBody });
    expect(failures.map((f) => f.match)).toContain('David');
    expect(PERSON_NAMES.message).toMatch(/the reviewer.*the owner|the owner.*the reviewer/);
  });

  it('flags a person name inside an inline code span', () => {
    const prBody = 'see the fix by `Remy` here';
    expect(collectPersonNameFailures({ prBody }).length).toBeGreaterThan(0);
  });

  it('flags a product name inside a ~~~ fence and reports the fix', () => {
    const prBody = ['~~~', 'Sortaria', '~~~'].join('\n');
    const failures = collectProductDomainFailures({ prBody });
    expect(failures.map((f) => f.match)).toContain('Sortaria');
    expect(PRODUCT_DOMAIN.message).toMatch(/context-independent/);
  });
});
