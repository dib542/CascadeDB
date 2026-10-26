import { describe, expect, it } from 'vitest';
import { createInMemoryEntityStore, createInMemoryStoreDriver } from './inMemoryStore.js';
import {
  ConditionalPutFailedError,
  createEntityStore,
  ParentMissingError,
  versionedPutSpecs,
} from './store.js';
import { nowDateString } from './primitives.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';

const T1 = nowDateString(new Date('2026-01-01T00:00:00.000Z'));
const T2 = nowDateString(new Date('2026-01-02T00:00:00.000Z'));
const T3 = nowDateString(new Date('2026-01-03T00:00:00.000Z'));

describe('InMemory entity store', () => {
  it('gets, puts, and queries by pk with an sk prefix', async () => {
    const store = createInMemoryEntityStore();
    await store.put({ pk: 'USER-w', sk: 'NOTE-a', title: 'one' });
    await store.put({ pk: 'USER-w', sk: 'NOTE-b', title: 'two' });
    await store.put({ pk: 'USER-other', sk: 'NOTE-c', title: 'nope' });

    expect(await store.get({ pk: 'USER-w', sk: 'NOTE-a' })).toEqual({
      pk: 'USER-w',
      sk: 'NOTE-a',
      title: 'one',
    });
    expect(await store.get({ pk: 'USER-w', sk: 'missing' })).toBeNull();

    const rows = await store.query({ pk: 'USER-w', skBeginsWith: 'NOTE-' });
    expect(rows.map((row) => row.sk)).toEqual(['NOTE-a', 'NOTE-b']);
    expect(await store.query({ pk: 'USER-w', skBeginsWith: 'NOTE-', limit: 1 })).toHaveLength(1);
  });

  it('does not leak stored state through a returned reference', async () => {
    const store = createInMemoryEntityStore();
    await store.put({ pk: 'USER-w', sk: 'NOTE-a', data: { title: 'one' } });
    const read = await store.get({ pk: 'USER-w', sk: 'NOTE-a' });
    (read?.data as { title: string }).title = 'mutated';
    expect((await store.get({ pk: 'USER-w', sk: 'NOTE-a' }))?.data).toEqual({ title: 'one' });
  });

  it('applies the sparse-flag boundary: encodes on write, decodes on read', async () => {
    // Read the driver directly for the stored form and the wrapped store for
    // the application form — the round trip is exactly the store boundary.
    const driver = createInMemoryStoreDriver();
    const store = createEntityStore(driver);
    await store.put({ pk: 'X', sk: 'Y', is_latest: true, title: 'v' });

    expect((await driver.get({ pk: 'X', sk: 'Y' }))?.is_latest).toBe(1);
    expect((await store.get({ pk: 'X', sk: 'Y' }))?.is_latest).toBe(true);
  });

  it('writes VERSION-latest plus canonical VERSION-{padded} with OCC +1', async () => {
    const store = createInMemoryEntityStore();
    const pk = 'USER-writer--NOTE-1';

    await store.transactWrite({
      puts: versionedPutSpecs(
        pk,
        { type: 'NOTE', type_version: 1, data: { title: 'v1' }, date_updated: T1 },
        1,
        null,
      ),
    });
    expect((await store.get({ pk, sk: VERSION_LATEST_SK }))?.data).toEqual({ title: 'v1' });
    expect((await store.get({ pk, sk: versionSortKey(1) }))?.data).toEqual({ title: 'v1' });

    await store.transactWrite({
      puts: versionedPutSpecs(
        pk,
        { type: 'NOTE', type_version: 1, data: { title: 'v2' }, date_updated: T2 },
        2,
        { date_updated: T1 },
      ),
    });
    expect((await store.get({ pk, sk: VERSION_LATEST_SK }))?.data).toEqual({ title: 'v2' });
    expect((await store.get({ pk, sk: versionSortKey(1) }))?.data).toEqual({ title: 'v1' });

    // A second writer racing the same version hits the canonical OCC guard.
    await expect(
      store.transactWrite({
        puts: versionedPutSpecs(
          pk,
          { type: 'NOTE', type_version: 1, data: { title: 'race' }, date_updated: T3 },
          2,
          { date_updated: T2 },
        ),
      }),
    ).rejects.toBeInstanceOf(ConditionalPutFailedError);
  });

  it('rejects a stale writer and leaves VERSION-latest unchanged', async () => {
    const store = createInMemoryEntityStore();
    const pk = 'USER-writer--NOTE-1';
    await store.transactWrite({
      puts: versionedPutSpecs(
        pk,
        { type: 'NOTE', data: { title: 'v1' }, date_updated: T1 },
        1,
        null,
      ),
    });
    await store.transactWrite({
      puts: versionedPutSpecs(pk, { type: 'NOTE', data: { title: 'v2' }, date_updated: T2 }, 2, {
        date_updated: T1,
      }),
    });

    // A writer still holding the v1 snapshot (it read latest at T1) tries to
    // write v3. Its canonical slot is free, but latest has already moved to T2,
    // so the companion guard fails and cancels the whole transaction.
    await expect(
      store.transactWrite({
        puts: versionedPutSpecs(
          pk,
          { type: 'NOTE', data: { title: 'stale-v3' }, date_updated: T3 },
          3,
          {
            date_updated: T1,
          },
        ),
      }),
    ).rejects.toBeInstanceOf(ConditionalPutFailedError);

    // latest still points at v2, and the stale canonical V3 was not written.
    expect((await store.get({ pk, sk: VERSION_LATEST_SK }))?.data).toEqual({ title: 'v2' });
    expect(await store.get({ pk, sk: versionSortKey(3) })).toBeNull();
  });

  it('lets a current writer move VERSION-latest forward', async () => {
    const store = createInMemoryEntityStore();
    const pk = 'USER-writer--NOTE-1';
    await store.transactWrite({
      puts: versionedPutSpecs(
        pk,
        { type: 'NOTE', data: { title: 'v1' }, date_updated: T1 },
        1,
        null,
      ),
    });
    await store.transactWrite({
      puts: versionedPutSpecs(pk, { type: 'NOTE', data: { title: 'v2' }, date_updated: T2 }, 2, {
        date_updated: T1,
      }),
    });

    const latest = await store.get({ pk, sk: VERSION_LATEST_SK });
    expect(latest?.data).toEqual({ title: 'v2' });
    expect(latest?.date_updated).toBe(T2);
  });

  it('treats an identical VERSION-latest rewrite as a no-op', async () => {
    const store = createInMemoryEntityStore();
    const pk = 'USER-writer--NOTE-1';
    await store.transactWrite({
      puts: versionedPutSpecs(
        pk,
        { type: 'NOTE', data: { title: 'v1' }, date_updated: T1 },
        1,
        null,
      ),
    });
    const before = await store.get({ pk, sk: VERSION_LATEST_SK });

    // Re-apply only the latest companion, identical content, with the seen it
    // still holds: the guard passes (unchanged since read), the write is
    // identical, so nothing throws and nothing changes.
    const [, latestPut] = versionedPutSpecs(
      pk,
      { type: 'NOTE', data: { title: 'v1' }, date_updated: T1 },
      1,
      { date_updated: T1 },
    );
    await store.transactWrite({ puts: [latestPut] });

    expect(await store.get({ pk, sk: VERSION_LATEST_SK })).toEqual(before);
  });

  it('still throws for a ConditionExpression form it does not support', async () => {
    const store = createInMemoryEntityStore();
    await expect(
      store.transactWrite({
        puts: [{ item: { pk: 'X', sk: 'Y' }, conditionExpression: 'attribute_exists(pk)' }],
      }),
    ).rejects.toThrow(/unsupported ConditionExpression/);
  });

  it('cancels the whole transaction when a parent condition check fails', async () => {
    const store = createInMemoryEntityStore();
    // Non-version keys: version keys are reserved for versionedPutSpecs, which
    // the runtime guard enforces for a raw put / transactWrite.
    const parent = { pk: 'USER-writer', sk: 'PROFILE' };
    const childPut = { item: { pk: 'USER-writer--NOTE-1', sk: 'DATA', data: {} } };

    await expect(
      store.transactWrite({ puts: [childPut], conditionChecks: [parent] }),
    ).rejects.toBeInstanceOf(ParentMissingError);
    expect(await store.get(childPut.item)).toBeNull();

    await store.put({ ...parent, data: {} });
    await store.transactWrite({ puts: [childPut], conditionChecks: [parent] });
    expect(await store.get(childPut.item)).not.toBeNull();
  });

  it('rejects a transaction that targets one item more than once', async () => {
    const store = createInMemoryEntityStore();
    const item = { pk: 'X', sk: 'Y', v: 1 };
    const key = { pk: 'X', sk: 'Y' };

    await expect(
      store.transactWrite({ puts: [{ item }, { item: { ...item, v: 2 } }] }),
    ).rejects.toThrow(/one item/);
    await expect(
      store.transactWrite({ puts: [{ item }], updates: [{ key, set: { v: 3 } }] }),
    ).rejects.toThrow(/one item/);
    await expect(store.transactWrite({ puts: [{ item }], conditionChecks: [key] })).rejects.toThrow(
      /one item/,
    );
  });

  it('applies aggregate updates (setIfNotExists, set, add) and round-trips flags', async () => {
    const store = createInMemoryEntityStore();
    const key = { pk: 'USER-w--FOLLOW_SUMMARY', sk: 'SUMMARY' };

    await store.transactWrite({
      puts: [],
      updates: [
        {
          key,
          setIfNotExists: { is_type_follow_summary: true, type: 'FOLLOW_SUMMARY' },
          set: { date_updated: '2026-01-01T00:00:00.000Z' },
          add: { following_count: 1 },
        },
      ],
    });
    await store.transactWrite({ puts: [], updates: [{ key, add: { following_count: 1 } }] });

    const row = await store.get(key);
    expect(row).toMatchObject({
      following_count: 2,
      is_type_follow_summary: true,
      type: 'FOLLOW_SUMMARY',
      date_updated: '2026-01-01T00:00:00.000Z',
    });
  });
});
