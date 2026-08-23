import { isUuidV7 } from './uuid.js';

export const PK_SEPARATOR = '#';

export function cascadingPartitionKey(segments: readonly string[]): string {
  if (segments.length === 0) {
    throw new Error('partition key requires at least one segment');
  }
  for (const segment of segments) {
    if (segment.length === 0 || segment.includes(PK_SEPARATOR)) {
      throw new Error('partition key segments must be non-empty and must not contain #');
    }
  }
  return segments.join(PK_SEPARATOR);
}

export function partitionKeyTail(pk: string): string {
  const index = pk.lastIndexOf(PK_SEPARATOR);
  return index === -1 ? pk : pk.slice(index + 1);
}

/**
 * Writer-owned cascading partition keys.
 *
 * The last segment must be the writer's `user_id` or a server-minted UUIDv7
 * that writer already owns. This is a security convention, not a Dynamo grant:
 * a hostile writer can only concentrate writes on partitions they already own
 * (self-DoS). They cannot target another writer's keyspace.
 */
export function assertWriterOwnedPartitionKey(
  pk: string,
  writerUserId: string,
  ownedMintedIds: ReadonlySet<string>,
): void {
  const tail = partitionKeyTail(pk);
  if (tail === writerUserId) {
    return;
  }
  if (ownedMintedIds.has(tail) && isUuidV7(tail)) {
    return;
  }
  throw new Error(
    `partition key tail must be writer user_id or a writer-owned minted UUIDv7: ${pk}`,
  );
}

export function userOwnedPartitionKey(userId: string, ...head: readonly string[]): string {
  return cascadingPartitionKey([...head, userId]);
}

export function mintedOwnedPartitionKey(
  mintedEntityId: string,
  ...head: readonly string[]
): string {
  if (!isUuidV7(mintedEntityId)) {
    throw new Error('minted partition key tail must be a UUIDv7');
  }
  return cascadingPartitionKey([...head, mintedEntityId]);
}
