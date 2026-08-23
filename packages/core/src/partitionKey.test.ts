import { describe, expect, it } from 'vitest';
import {
  assertWriterOwnedPartitionKey,
  mintedOwnedPartitionKey,
  partitionKeyTail,
  userOwnedPartitionKey,
} from './partitionKey.js';
import { mintEntityId } from './uuid.js';

describe('writer-owned cascading partition keys', () => {
  it('ends the pk in writer user_id or a minted UUIDv7', () => {
    const minted = mintEntityId();
    expect(userOwnedPartitionKey('user-1', 'USER')).toBe('USER#user-1');
    expect(mintedOwnedPartitionKey(minted, 'NOTE')).toBe(`NOTE#${minted}`);
    expect(partitionKeyTail(`NOTE#${minted}`)).toBe(minted);
  });

  it('accepts only writer-owned tails (self-DoS keyspace)', () => {
    const owned = mintEntityId();
    const other = mintEntityId();
    assertWriterOwnedPartitionKey('USER#user-1', 'user-1', new Set());
    assertWriterOwnedPartitionKey(`NOTE#${owned}`, 'user-1', new Set([owned]));
    expect(() =>
      assertWriterOwnedPartitionKey(`NOTE#${other}`, 'user-1', new Set([owned])),
    ).toThrow(/writer-owned/);
    expect(() => mintedOwnedPartitionKey('user-1', 'NOTE')).toThrow(/UUIDv7/);
  });
});
