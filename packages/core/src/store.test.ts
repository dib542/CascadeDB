import { describe, expect, it } from 'vitest';
import { buildUpdateExpression, versionedPutSpecs } from './store.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';

describe('buildUpdateExpression', () => {
  it('encodes is_* sparse flags (true → 1) and passes other values through', () => {
    const { ExpressionAttributeValues, UpdateExpression } = buildUpdateExpression({
      key: { pk: 'PK', sk: 'SK' },
      setIfNotExists: { is_type_follow_summary: true, type: 'FOLLOW_SUMMARY' },
    });
    const values = Object.values(ExpressionAttributeValues);
    // The flag lands as the encoded number, never a raw boolean — so it
    // survives decodeSparseFlags on read instead of throwing.
    expect(values).toContain(1);
    expect(values).not.toContain(true);
    expect(values).toContain('FOLLOW_SUMMARY');
    expect(UpdateExpression).toContain('if_not_exists');
  });

  it('builds SET (setIfNotExists/set) and ADD (counters) clauses', () => {
    const { UpdateExpression, ExpressionAttributeNames } = buildUpdateExpression({
      key: { pk: 'PK', sk: 'SK' },
      setIfNotExists: { date_created: '2026-01-01T00:00:00.000Z' },
      set: { date_updated: '2026-01-02T00:00:00.000Z' },
      add: { following_count: 1, follower_count: -1 },
    });
    expect(UpdateExpression).toContain('SET ');
    expect(UpdateExpression).toContain('ADD ');
    // Every attribute is aliased through a #name placeholder so reserved words
    // (e.g. `type`) are always safe.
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
