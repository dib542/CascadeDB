// Person/bot-name variants and false positives. Lives under the skipped tooling
// path, so its own sample strings do not trip the check it exercises.
import { describe, expect, it } from 'vitest';
import { commentsOnly, findPersonNameHits } from './denyWords.mjs';
import { collectPersonNameFailures } from './checkPersonNames.mjs';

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

  it('flags a lone Dex in prose, a fence, and an inline span', () => {
    expect(findPersonNameHits('reviewed by Dex')).not.toHaveLength(0); // prose
    expect(findPersonNameHits('```\nreviewed by Dex\n```')).not.toHaveLength(0); // fenced
    expect(findPersonNameHits('see `reviewed by Dex` here')).not.toHaveLength(0); // inline code
  });

  it('flags a lone Dex in the PR body and in a commit message', () => {
    // `/dev/null` is an empty, extension-less path, so the file scan finds
    // nothing and only the PR-text / commit-message branches contribute.
    const fromBody = collectPersonNameFailures({ paths: ['/dev/null'], prBody: 'thanks Dex' });
    expect(fromBody.some((failure) => failure.source === 'PR body')).toBe(true);

    const fromCommit = collectPersonNameFailures({
      paths: ['/dev/null'],
      commitMessages: [{ subject: 'chore: thanks', body: 'reviewed by Dex' }],
    });
    expect(fromCommit.some((failure) => failure.source.startsWith('commit'))).toBe(true);
  });

  it('does not flag a lone dex inside a code identifier, nor real code words', () => {
    // Code files are scanned comments-only, so `const dex = index;` is blanked.
    expect(findPersonNameHits(commentsOnly('const dex = index;'))).toHaveLength(0);
    // `dexterity` is one non-name token; `index` is never a name.
    expect(findPersonNameHits('const dexterity = index;')).toHaveLength(0);
  });

  it('scans comments but not identifiers in source', () => {
    const src = ['const dex = index; // reviewed by Owen', 'function remyThing() {}'].join('\n');
    const matches = findPersonNameHits(commentsOnly(src)).map((hit) => hit.match.toLowerCase());
    expect(matches).toContain('owen'); // from the comment
    expect(matches).not.toContain('remy'); // identifier is code, dropped
    expect(matches).not.toContain('dex'); // identifier is code, dropped
  });
});
