import { describe, expect, it } from 'vitest';
import { collectBadImports, findBadImports, IMPORT_ERROR } from './check-ts-imports.ts';

// The string specifiers below resolve relative to `packages/core/src`, where the
// sibling `.ts` sources exist, so the check flags the `.js` form and clears the
// `.ts` form. (These are string literals, not this file's own imports, so they
// resolve against `scripts/` when this file is scanned and stay clean there.)
describe('ts-import-names check', () => {
  it('flags a relative .js import whose .ts sibling exists', () => {
    const hits = findBadImports(
      'packages/core/src/store.ts',
      "import { x } from './sparseFlags.js';",
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.match).toBe('./sparseFlags.js');
  });

  it('accepts the .ts specifier for the same module', () => {
    expect(
      findBadImports('packages/core/src/store.ts', "import { x } from './sparseFlags.ts';"),
    ).toHaveLength(0);
  });

  it('leaves package specifiers and a .js with no .ts sibling alone', () => {
    expect(findBadImports('packages/core/src/store.ts', "import { v4 } from 'uuid';")).toHaveLength(
      0,
    );
    expect(
      findBadImports('packages/core/src/store.ts', "import x from './not-a-real-module.js';"),
    ).toHaveLength(0);
  });

  it('finds the sibling for a bare and a dynamic import too', () => {
    expect(findBadImports('packages/core/src/store.ts', "import './version.js';")).toHaveLength(1);
    expect(
      findBadImports('packages/core/src/store.ts', "await import('./version.js');"),
    ).toHaveLength(1);
  });

  it('names the Node 24 fix in its error', () => {
    expect(IMPORT_ERROR).toContain('Node 24 strips types');
  });

  it('passes over the whole repository', () => {
    expect(collectBadImports()).toEqual([]);
  });
});
