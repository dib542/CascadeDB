import { describe, expect, it } from 'vitest';
import {
  buildUpdateExpression,
  createEntityStore,
  type EntityStore,
  versionedPutSpecs,
} from './store.js';
import { createInMemoryStoreDriver } from './inMemoryStore.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';

describe('buildUpdateExpression', () => {
  it('is a pure translator: it does not encode sparse flags', () => {
    // The store boundary (createEntityStore) has already encoded the values by
    // the time a driver calls this, so the translator passes them through — a
    // boolean stays a boolean here, never becomes 1.
    const { ExpressionAttributeValues } = buildUpdateExpression({
      key: { pk: 'PK', sk: 'SK' },
      setIfNotExists: { is_type_follow_summary: true, type: 'FOLLOW_SUMMARY' },
    });
    const values = Object.values(ExpressionAttributeValues);
    expect(values).toContain(true);
    expect(values).not.toContain(1);
    expect(values).toContain('FOLLOW_SUMMARY');
  });

  it('emits SET (setIfNotExists then set) before ADD, aliasing every attribute', () => {
    const { UpdateExpression, ExpressionAttributeNames } = buildUpdateExpression({
      key: { pk: 'PK', sk: 'SK' },
      setIfNotExists: { date_created: '2026-01-01T00:00:00.000Z' },
      set: { date_updated: '2026-01-02T00:00:00.000Z' },
      add: { following_count: 1, follower_count: -1 },
    });
    expect(UpdateExpression).toMatch(/^SET .*if_not_exists.* ADD /);
    expect(Object.values(ExpressionAttributeNames)).toEqual(
      expect.arrayContaining(['date_created', 'date_updated', 'following_count', 'follower_count']),
    );
  });
});

describe('versionedPutSpecs', () => {
  it('guards the canonical snapshot with OCC and writes latest unconditionally', () => {
    const row = { type: 'NOTE', data: { title: 'hello' } };
    const [canonical, latest] = versionedPutSpecs('USER-w--NOTE-1', row, 2);

    expect(canonical.item.sk).toBe(versionSortKey(2));
    expect(canonical.conditionExpression).toBe('attribute_not_exists(pk)');

    expect(latest.item.sk).toBe(VERSION_LATEST_SK);
    expect(latest.item.is_latest).toBe(true);
    expect(latest.conditionExpression).toBeUndefined();
  });
});

describe('EntityStore contract', () => {
  it('is only constructible through createEntityStore', () => {
    // A hand-rolled store object lacks the private brand createEntityStore sets,
    // so it cannot satisfy EntityStore and cannot silently skip the boundary.
    const handRolled = {
      get: async () => null,
      put: async () => {},
      transactWrite: async () => {},
      query: async () => [],
    };
    // @ts-expect-error missing the private brand only createEntityStore can set
    const skipsBoundary: EntityStore = handRolled;
    expect(skipsBoundary).toBeDefined();

    const proper: EntityStore = createEntityStore(createInMemoryStoreDriver());
    expect(proper).toBeDefined();
  });
});
