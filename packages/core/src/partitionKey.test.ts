import { describe, expect, it } from 'vitest';
import {
  assertWriterOwnedPartitionKey,
  cascadingPartitionKey,
  labeledSegment,
  partitionKeyRoot,
  partitionKeyTail,
} from './partitionKey.js';
import { uuidv7 } from './uuid.js';

describe('cascading partition keys', () => {
  it('joins labeled segments with the -- separator', () => {
    const briefId = uuidv7();
    const pk = cascadingPartitionKey([
      labeledSegment('USER', 'user-1'),
      labeledSegment('BRIEF', briefId),
    ]);
    expect(pk).toBe(`USER-user-1--BRIEF-${briefId}`);
    expect(partitionKeyRoot(pk)).toBe('USER-user-1');
    expect(partitionKeyTail(pk)).toBe(`BRIEF-${briefId}`);
  });

  it('rejects a segment that would break the -- separator', () => {
    expect(() => labeledSegment('US--ER', 'x')).toThrow(/must not contain "-"/);
    expect(() => cascadingPartitionKey(['USER--x'])).toThrow(/must not contain "--"/);
    expect(() => cascadingPartitionKey([])).toThrow(/at least one segment/);
  });
});

describe('writer-owned partition keys', () => {
  it('accepts a key rooted at the writer user_id', () => {
    // USER-{writer} and USER-{writer}--FOLLOWING both root at the writer, so
    // concentrated writes are self-DoS only — no minted tail required.
    expect(() =>
      assertWriterOwnedPartitionKey({
        pk: 'USER-user-1',
        writerUserId: 'user-1',
        ownedMintedIds: new Set(),
      }),
    ).not.toThrow();
    expect(() =>
      assertWriterOwnedPartitionKey({
        pk: 'USER-user-1--FOLLOWING',
        writerUserId: 'user-1',
        ownedMintedIds: new Set(),
      }),
    ).not.toThrow();
  });

  it('accepts a cross-user key whose tail is a server-minted UUIDv7 the writer owns', () => {
    // A feedback row written into another user's partition is safe because its
    // own tail is unique per instance: a million writes make a million partitions.
    const feedbackId = uuidv7();
    expect(() =>
      assertWriterOwnedPartitionKey({
        pk: `USER-author--FEEDBACK-${feedbackId}`,
        writerUserId: 'giver-9',
        ownedMintedIds: new Set([feedbackId]),
      }),
    ).not.toThrow();
  });

  it('rejects the flipped direction that concentrates writes on a victim partition', () => {
    // USER-{victim}--FOLLOWER, sk USER-{follower} would let sock-puppets pile
    // writes onto a popular user's single partition. Not writer-owned.
    expect(() =>
      assertWriterOwnedPartitionKey({
        pk: 'USER-victim--FOLLOWER',
        writerUserId: 'attacker-3',
        ownedMintedIds: new Set(),
      }),
    ).toThrow(/not writer-owned/);
  });

  it('rejects a minted tail the writer does not own', () => {
    const someoneElsesId = uuidv7();
    expect(() =>
      assertWriterOwnedPartitionKey({
        pk: `USER-author--FEEDBACK-${someoneElsesId}`,
        writerUserId: 'giver-9',
        ownedMintedIds: new Set([uuidv7()]),
      }),
    ).toThrow(/not writer-owned/);
  });
});
