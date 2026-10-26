import { describe, expect, it } from 'vitest';
import { createInMemoryEntityStore } from './inMemoryStore.js';
import { versionSortKey, versionedKeys } from './version.js';

describe('put guards version sort keys at the type level', () => {
  it('keeps behaviour for a non-version row', async () => {
    const store = createInMemoryEntityStore();
    await store.put({ pk: 'USER-w', sk: 'PROFILE', data: { title: 'ok' } });
    expect(await store.get({ pk: 'USER-w', sk: 'PROFILE' })).toMatchObject({
      data: { title: 'ok' },
    });
  });

  // Type-only: never executed, but tsc checks the body. A raw `put` of a
  // version sort key must be a type error that points at versionedPutSpecs; if
  // the guard regressed, the `@ts-expect-error` lines would themselves error.
  async function _versionKeysAreRejected(store = createInMemoryEntityStore()) {
    // @ts-expect-error a canonical version key must be written via versionedPutSpecs, not put
    await store.put({ pk: 'USER-w', sk: versionSortKey(1), data: {} });
    // @ts-expect-error the latest companion must be written via versionedPutSpecs, not put
    await store.put({ pk: 'USER-w', sk: versionedKeys('USER-w', 1).latest.sk, data: {} });
  }
});
