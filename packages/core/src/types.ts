import type { DateString, UUIDv4 } from './primitives.js';
import type { VersionLatestSortKey, VersionSortKey } from './version.js';

/** The composite primary key every row is addressed by. */
export type EntityKey = {
  pk: string;
  sk: string;
};

// --- Row shapes -----------------------------------------------------------
//
// The store is generic over the entity-type string: a consumer supplies its
// own `EntityType` union (ClosetFriend's `'USER' | 'ITEM' | ...`, a later
// consumer's own set) as the `T` parameter. This package never enumerates
// product types.

/**
 * The `is_type_<type>` SparseFlag every row carries so a scan/index can select
 * one entity type. `Lowercase<T>` keeps the flag name derivable from the type
 * discriminant, so `'USER_BRIEF'` pairs with `is_type_user_brief`.
 */
export type EntityFlag<T extends string> = {
  [K in `is_type_${Lowercase<T>}`]: true;
};

/**
 * Shared base for every persisted row: the type SparseFlag, the primary key,
 * the type discriminant, the creation clock, and the soft-delete tombstone.
 * The store never hard-deletes — a delete is a new row (or version) carrying
 * `is_deleted`, so history stays intact.
 */
export type RowBase<T extends string> = EntityFlag<T> & {
  pk: string;
  sk: string;
  type: T;
  date_created: DateString;
  is_deleted?: true;
};

/** Every write-time row adds the idempotency key its write is replayed on. */
export type EntityRow<T extends string> = RowBase<T> & {
  idempotency_id: UUIDv4;
};

/**
 * A versioned row: one canonical `VERSION-{padded}` snapshot plus one
 * `VERSION-latest` companion, both in the same partition. `type_version` is the
 * schema version of `data`; the OCC counter is a consumer field (whichever key
 * the consumer increments per write). `data` is the consumer's payload.
 */
export type VersionedEntityRow<T extends string, TPayload> = EntityRow<T> & {
  // The canonical padded key (`VERSION-{padded}`, from `versionSortKey`) or the
  // `VERSION-latest` companion. Not `VERSION-${number}`: a padded value such as
  // `VERSION-00000001` does not satisfy `${number}`.
  sk: VersionSortKey | VersionLatestSortKey;
  date_updated: DateString;
  type_version: number;
  is_latest?: true;
  data: TPayload;
};

/**
 * A join row: a single written row, no `latest` companion. Most joins carry
 * reverse-lookup keys for the other direction of a many-to-many edge; edges
 * that only fan out from one side omit them, so both are optional.
 */
export type JoinEntityRow<T extends string, TPayload> = EntityRow<T> & {
  pk_reverse?: string;
  sk_reverse?: string;
  data: TPayload;
};

/**
 * An aggregate row: a server-maintained running tally, updated in place via
 * atomic ADD rather than rewritten as a new version. It mirrors the row base
 * but swaps the write-time idempotency key (an accreted counter has no single
 * write to key on) for a required, server-stamped `date_updated`.
 */
export type AggregateEntityRow<T extends string> = RowBase<T> & {
  date_updated: DateString;
};
