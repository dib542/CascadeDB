import { describe, expect, it } from 'vitest';
import { createInMemoryEntityStore } from './inMemoryStore.js';
import { nowDateString } from './primitives.js';
import { versionedPutSpecs } from './store.js';
import { VERSION_LATEST_SK, padVersion, versionSortKey, versionedKeys } from './version.js';

describe('raw writes of a version sort key are rejected', () => {
  it('keeps behaviour for a non-version row', async () => {
    const store = createInMemoryEntityStore();
    await store.put({ pk: 'USER-w', sk: 'PROFILE', data: { title: 'ok' } });
    expect(await store.get({ pk: 'USER-w', sk: 'PROFILE' })).toMatchObject({
      data: { title: 'ok' },
    });
  });

  it('allows a versionedPutSpecs write (the guarded path)', async () => {
    const store = createInMemoryEntityStore();
    const now = nowDateString(new Date('2026-01-01T00:00:00.000Z'));
    await store.transactWrite({
      puts: versionedPutSpecs(
        'USER-w--NOTE-1',
        { type: 'NOTE', date_updated: now, data: {} },
        1,
        null,
      ),
    });
    expect(await store.get({ pk: 'USER-w--NOTE-1', sk: versionSortKey(1) })).not.toBeNull();
  });

  it('rejects a raw put of VERSION_LATEST_SK at runtime, naming versionedPutSpecs', async () => {
    const store = createInMemoryEntityStore();
    const latest: string = VERSION_LATEST_SK; // widened; the type guard cannot see it
    await expect(store.put({ pk: 'USER-w', sk: latest, data: {} })).rejects.toThrow(
      /versionedPutSpecs/,
    );
  });

  it('rejects an unconditioned versioned transactWrite put at runtime', async () => {
    const store = createInMemoryEntityStore();
    await expect(
      store.transactWrite({
        puts: [{ item: { pk: 'USER-w--NOTE-1', sk: versionSortKey(1), data: {} } }],
      }),
    ).rejects.toThrow(/versionedPutSpecs/);
  });

  it('rejects a raw put of a template-literal version key at runtime', async () => {
    // The template erases the brand and widens to string, so the type guard
    // cannot see it; the runtime guard catches it.
    const store = createInMemoryEntityStore();
    await expect(
      store.put({ pk: 'USER-w', sk: `VERSION-${padVersion(1)}`, data: {} }),
    ).rejects.toThrow(/versionedPutSpecs/);
  });

  // Type-only: never executed, but tsc checks the body. These are the
  // non-widening shapes (a branded key and the latest companion type); each
  // `@ts-expect-error` would itself error if the guard regressed.
  async function _versionKeysAreRejectedAtTheTypeLevel(store = createInMemoryEntityStore()) {
    // @ts-expect-error a canonical version key must go through versionedPutSpecs
    await store.put({ pk: 'USER-w', sk: versionSortKey(1), data: {} });
    // @ts-expect-error the latest companion must go through versionedPutSpecs
    await store.put({ pk: 'USER-w', sk: versionedKeys('USER-w', 1).latest.sk, data: {} });
  }
});
