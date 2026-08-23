import { describe, expect, it } from 'vitest';
import { InMemoryEntityStore } from './inMemoryStore.js';
import {
  buildUpdateExpression,
  ConditionalPutFailedError,
  ParentMissingError,
  parentExistsCheck,
  versionedWriteItems,
} from './store.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';

describe('buildUpdateExpression', () => {
  it('SETs defined attributes and REMOVEs sparse undefined', () => {
    const parts = buildUpdateExpression({
      updated_at: '2026-08-23T08:00:00.000Z',
      deleted: undefined,
    });
    expect(parts.UpdateExpression).toBe('SET #updated_at = :updated_at REMOVE #deleted');
    expect(parts.ExpressionAttributeNames).toEqual({
      '#updated_at': 'updated_at',
      '#deleted': 'deleted',
    });
    expect(parts.ExpressionAttributeValues).toEqual({
      ':updated_at': '2026-08-23T08:00:00.000Z',
    });
  });
});

describe('InMemoryEntityStore', () => {
  it('gets, puts, and queries by pk/sk only', async () => {
    const store = new InMemoryEntityStore();
    await store.put({ pk: 'USER#w', sk: 'NOTE#a', title: 'one' });
    await store.put({ pk: 'USER#w', sk: 'NOTE#b', title: 'two' });
    await store.put({ pk: 'USER#other', sk: 'NOTE#c', title: 'nope' });

    expect(await store.get({ pk: 'USER#w', sk: 'NOTE#a' })).toEqual({
      pk: 'USER#w',
      sk: 'NOTE#a',
      title: 'one',
    });

    const page = await store.query({ pk: 'USER#w', skBeginsWith: 'NOTE#', limit: 1 });
    expect(page.items).toEqual([{ pk: 'USER#w', sk: 'NOTE#a', title: 'one' }]);
    expect(page.lastEvaluatedKey).toEqual({ pk: 'USER#w', sk: 'NOTE#a' });

    const rest = await store.query({
      pk: 'USER#w',
      skBeginsWith: 'NOTE#',
      exclusiveStartKey: page.lastEvaluatedKey,
    });
    expect(rest.items.map((item) => item.sk)).toEqual(['NOTE#b']);
  });

  it('writes VERSION-latest plus canonical VERSION-{padded} with OCC +1', async () => {
    const store = new InMemoryEntityStore();
    const pk = 'USER#writer';

    await store.transactWrite(versionedWriteItems(pk, { title: 'v1', version: 1 }, 0));

    const createdLatest = await store.get({ pk, sk: VERSION_LATEST_SK });
    const createdCanonical = await store.get({ pk, sk: versionSortKey(1) });
    expect(createdLatest?.['version']).toBe(1);
    expect(createdCanonical?.['title']).toBe('v1');

    await store.transactWrite(versionedWriteItems(pk, { title: 'v2', version: 2 }, 1));
    expect((await store.get({ pk, sk: VERSION_LATEST_SK }))?.['version']).toBe(2);
    expect((await store.get({ pk, sk: versionSortKey(1) }))?.['title']).toBe('v1');
    expect((await store.get({ pk, sk: versionSortKey(2) }))?.['title']).toBe('v2');

    await expect(
      store.transactWrite(versionedWriteItems(pk, { title: 'stale', version: 2 }, 1)),
    ).rejects.toBeInstanceOf(ConditionalPutFailedError);
  });

  it('fails a parent condition check with ParentMissingError', async () => {
    const store = new InMemoryEntityStore();
    const parent = { pk: 'USER#writer', sk: VERSION_LATEST_SK };

    await expect(
      store.transactWrite([
        parentExistsCheck(parent),
        { type: 'put', item: { pk: 'NOTE#child', sk: VERSION_LATEST_SK, version: 1 } },
      ]),
    ).rejects.toBeInstanceOf(ParentMissingError);

    expect(await store.get({ pk: 'NOTE#child', sk: VERSION_LATEST_SK })).toBeUndefined();

    await store.put({ ...parent, version: 1 });
    await store.transactWrite([
      parentExistsCheck(parent),
      { type: 'put', item: { pk: 'NOTE#child', sk: VERSION_LATEST_SK, version: 1 } },
    ]);
    expect(await store.get({ pk: 'NOTE#child', sk: VERSION_LATEST_SK })).toMatchObject({
      version: 1,
    });
  });

  it('rejects unconditional-create collisions', async () => {
    const store = new InMemoryEntityStore();
    const item = { pk: 'USER#w', sk: VERSION_LATEST_SK, version: 1 };
    await store.put(item, { conditionExpression: 'attribute_not_exists(pk)' });
    await expect(
      store.put(item, { conditionExpression: 'attribute_not_exists(pk)' }),
    ).rejects.toBeInstanceOf(ConditionalPutFailedError);
  });
});
