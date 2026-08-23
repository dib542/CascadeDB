import { isUuidv7 } from './uuid.js';

/**
 * Writer-owned cascading partition keys.
 *
 * A partition key is a `--`-joined chain of labeled segments —
 * `USER-{user_id}`, `USER-{user_id}--CHILD-{child_id}`,
 * `USER-{user_id}--FOLLOWING`. The separator is `--`, not a single character,
 * so a segment value that itself contains one `-` (a UUID does) never collides
 * with a boundary; segments reject a literal `--`.
 *
 * ── The security property (do not weaken) ────────────────────────────────
 * The partition direction is a security property, not a query-shape
 * preference. The hot-partition denial-of-service criterion is "many distinct
 * writers concentrate writes into one partition", not "the key contains
 * another user's id". A key is safe when EITHER:
 *
 *   (a) it ends in a server-minted UUIDv7 unique to the entity instance, so
 *       every write gets its own partition — a bot writing a million rows
 *       makes a million partitions, not a million writes to one; OR
 *   (b) it is rooted at the writer's own `user_id`, so concentrated writes
 *       pile onto the writer's own partition. Self-DoS only.
 *
 * A key that is neither — rooted at a victim's id with a non-minted tail, such
 * as the flipped `USER-{victim}--FOLLOWER` direction — lets an attacker
 * concentrate writes into a partition they do not own. `assertWriterOwned-
 * PartitionKey` rejects exactly that case.
 */
export const PK_SEGMENT_SEPARATOR = '--';

const SEGMENT_LABEL_SEPARATOR = '-';

function assertSegment(segment: string): void {
  if (segment.length === 0 || segment.includes(PK_SEGMENT_SEPARATOR)) {
    throw new Error(
      `partition key segment must be non-empty and must not contain "--": ${segment}`,
    );
  }
}

/** One labeled segment, e.g. `labeledSegment('USER', id)` → `USER-<id>`. */
export function labeledSegment(label: string, value: string): string {
  if (label.length === 0 || label.includes(SEGMENT_LABEL_SEPARATOR)) {
    throw new Error(`segment label must be non-empty and must not contain "-": ${label}`);
  }
  const segment = `${label}${SEGMENT_LABEL_SEPARATOR}${value}`;
  assertSegment(segment);
  return segment;
}

/** Join labeled segments into a cascading partition key with `--`. */
export function cascadingPartitionKey(segments: readonly string[]): string {
  if (segments.length === 0) {
    throw new Error('partition key requires at least one segment');
  }
  for (const segment of segments) assertSegment(segment);
  return segments.join(PK_SEGMENT_SEPARATOR);
}

function segments(pk: string): string[] {
  return pk.split(PK_SEGMENT_SEPARATOR);
}

/** The value carried by a segment: the part after the first `-`, else the whole. */
function segmentValue(segment: string): string {
  const index = segment.indexOf(SEGMENT_LABEL_SEPARATOR);
  return index === -1 ? segment : segment.slice(index + 1);
}

/** The first segment of a cascading key (the partition root). */
export function partitionKeyRoot(pk: string): string {
  return segments(pk)[0] ?? pk;
}

/** The last segment of a cascading key. */
export function partitionKeyTail(pk: string): string {
  const parts = segments(pk);
  return parts[parts.length - 1] ?? pk;
}

/**
 * Enforce the writer-owned property above. Accepts when the root segment's
 * value is the writer's `user_id` (case b), or the tail segment's value is a
 * server-minted UUIDv7 the writer owns (case a). `ownedMintedIds` is the set of
 * ids the server minted for this writer during the request. Throws otherwise.
 */
export function assertWriterOwnedPartitionKey(args: {
  pk: string;
  writerUserId: string;
  ownedMintedIds: ReadonlySet<string>;
}): void {
  const { pk, writerUserId, ownedMintedIds } = args;
  const rootValue = segmentValue(partitionKeyRoot(pk));
  if (rootValue === writerUserId) return;

  const tailValue = segmentValue(partitionKeyTail(pk));
  if (isUuidv7(tailValue) && ownedMintedIds.has(tailValue)) return;

  throw new Error(
    `partition key is not writer-owned: ${pk} (root must be the writer user_id, ` +
      `or the tail must be a server-minted UUIDv7 the writer owns)`,
  );
}
