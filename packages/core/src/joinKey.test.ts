import { describe, expect, it } from 'vitest';
import type { JoinPartitionKey, JoinSortKey } from './types.ts';
import { padVersion } from './version.ts';

describe('JoinSortKey names each side version with no role suffix', () => {
  it('accepts a versioned join key and partition key', () => {
    const id = 'u1';
    const other = 'i1';
    const sk: JoinSortKey = `USER-${id}--ITEM-${other}--VERSION-${padVersion(1)}`;
    const pk: JoinPartitionKey = `USER-${id}--OUTFIT-${other}--VERSION-${padVersion(2)}--ITEM`;
    expect(sk.endsWith('--VERSION-00000001')).toBe(true);
    expect(pk.endsWith('--VERSION-00000002--ITEM')).toBe(true);
  });

  // Type-only: never executed, but tsc checks the body. If the type regressed
  // to allow an unversioned or role-suffixed key, these lines would error.
  function _joinKeysAreVersionedAndRoleless() {
    // @ts-expect-error a join key must name each side's padded version
    const unversioned: JoinSortKey = `USER-u1--ITEM-i1`;
    // @ts-expect-error a role belongs in data, not as a key suffix after the version
    const roleSuffix: JoinSortKey = `USER-u1--ITEM-i1--VERSION-${padVersion(1)}--role`;
    return { unversioned, roleSuffix };
  }
});
