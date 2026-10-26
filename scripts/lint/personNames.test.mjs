// Person/bot-name variants and false positives. Lives under the skipped tooling
// path, so its own sample strings do not trip the check it exercises.
import { describe, expect, it } from 'vitest';
import { commentsOnly, findPersonNameHits } from './denyWords.mjs';

describe('person-name token detection', () => {
  it('catches names glued into identifiers and handles', () => {
    for (const handle of [
      'dex_bot',
      'GrokBot',
      'RemyReview',
      'Owen',
      '@remy-bot',
      'DexBot',
      'dexbot',
    ]) {
      expect(findPersonNameHits(handle).length).toBeGreaterThan(0);
    }
  });

  it('does not flag real code words or a lone dex', () => {
    // `index` and `dexterity` are not names; a lone `dex` is deliberately allowed.
    expect(findPersonNameHits('const dex = index;')).toHaveLength(0);
    expect(findPersonNameHits('const dexterity = index;')).toHaveLength(0);
  });

  it('scans comments but not identifiers in source', () => {
    const src = ['const dex = index; // reviewed by Owen', 'function remyThing() {}'].join('\n');
    const matches = findPersonNameHits(commentsOnly(src)).map((hit) => hit.match);
    expect(matches).toContain('Owen'); // from the comment
    expect(matches.map((m) => m.toLowerCase())).not.toContain('remy'); // identifier is code, dropped
  });
});
