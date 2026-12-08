// Variants of the product-domain mistake. Lives under the skipped tooling path,
// so its own sample strings do not trip the check it exercises. Each flagged
// case fails on the old case-sensitive, unbounded regex.
import { describe, expect, it } from 'vitest';
import { collectProductDomainFailures } from './checkProductDomain.ts';

const flags = (text: string): boolean => collectProductDomainFailures({ prBody: text }).length > 0;

describe('product-domain variants', () => {
  it('flags product names case-insensitively and across separator variants', () => {
    for (const variant of [
      'sortaria',
      'SORTARIA',
      'Closetfriend',
      'EntitySync',
      'entity sync',
      'entity-sync',
    ]) {
      expect(flags(variant)).toBe(true);
    }
  });

  it('flags the join-role terms only in a role or key-suffix context', () => {
    expect(flags('--SUPPORTING')).toBe(true);
    expect(flags("role: 'disputing'")).toBe(true);
  });

  it('does not flag the plain English words', () => {
    expect(flags('This driver is supporting conditional writes.')).toBe(false);
    expect(flags('two teams disputing a claim')).toBe(false);
    // and not inside a longer word
    expect(flags('the supportingdocs folder')).toBe(false);
  });
});
