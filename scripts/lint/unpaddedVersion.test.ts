// Unpadded-version variants. Lives under the skipped tooling path, and the
// check only scans .md/.ts, so this file's sample strings are not scanned.
import { describe, expect, it } from 'vitest';
import { collectUnpaddedVersionFailures } from './checkUnpaddedVersion.ts';

const flags = (text: string): boolean =>
  collectUnpaddedVersionFailures({ prBody: text }).length > 0;

describe('unpadded-version variants', () => {
  it('flags every non-{padded} placeholder, casing, spacing and digit form', () => {
    for (const variant of [
      'VERSION-{N}',
      'version-{n}',
      'VERSION-{n + 1}',
      'VERSION-{ n }',
      'VERSION-n',
      'VERSION-{version}',
      'VERSION-1',
      'VERSION-10',
    ]) {
      expect(flags(variant)).toBe(true);
    }
  });

  it('allows the padded placeholder, latest, and exactly eight digits', () => {
    for (const ok of ['VERSION-{padded}', 'VERSION-latest', 'VERSION-00000002']) {
      expect(flags(ok)).toBe(false);
    }
  });

  it('scans the PR title and body', () => {
    expect(collectUnpaddedVersionFailures({ prTitle: 'see VERSION-N' }).length).toBeGreaterThan(0);
    expect(
      collectUnpaddedVersionFailures({ prBody: 'see `VERSION-N` in body' }).length,
    ).toBeGreaterThan(0);
  });
});
