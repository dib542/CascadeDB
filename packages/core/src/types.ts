import type { DateString, UUIDv4 } from './primitives.js';
import type { PaddedNumberString, VersionLatestSortKey, VersionSortKey } from './version.js';

/** The composite primary key every row is addressed by. */
export type EntityKey = {
  pk: string;
  sk: string;
};

// --- Row shapes -----------------------------------------------------------
//
// The store is generic over the entity-type string: a consumer supplies its
// own `EntityType` union (e.g. `'USER' | 'ORDER' | ...`) as the `T` parameter.
// This package never enumerates product types.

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
 * A join sort key names each side it links and ends at a padded version —
 * `…--VERSION-{padded}` — with nothing after it. There is no role suffix: a
 * role (or any join detail) lives in `data`, and the type rejects a trailing
 * `--role`, so a versioned pair can hold only one join row. It also rejects an
 * unversioned key. The padded tail reuses `PaddedNumberString`, so only a
 * `padVersion` result satisfies it.
 */
export type JoinSortKey = `${string}--VERSION-${PaddedNumberString}`;

/**
 * A join partition key names a parent version's collection: the same versioned
 * chain plus one trailing collection label — `…--VERSION-{padded}--LABEL` (for
 * example `USER-{id}--OUTFIT-{id}--VERSION-{padded}--ITEM`).
 */
export type JoinPartitionKey = `${string}--VERSION-${PaddedNumberString}--${string}`;

/**
 * A join row links two entity VERSIONS, never bare (unversioned) entities, and
 * there is exactly one join row per versioned pair. Its key names the padded
 * version of each side it links (`JoinSortKey` / `JoinPartitionKey` enforce the
 * shape), so a link between one pair of versions can never land in another
 * pair's slot. The nature of the join — a role, a weight, any detail — lives in
 * `data`, never as a key suffix (a suffix would let one pair hold two
 * contradictory rows). Because versions are append-only, a new version of
 * either side gets its own join rows; a reader takes only the joins of the
 * version it is reading (normally the latest) and never unions links across
 * versions.
 *
 * A single written row, with no `VERSION-latest` companion: unlike a versioned
 * entity, nothing here points a reader at "the current version's" joins — the
 * padded version in the key is what scopes them. Most joins also carry
 * reverse-lookup keys (`pk_reverse` / `sk_reverse`) that swap the sides for the
 * other direction of the edge; edges that fan out from one side omit them, so
 * both are optional. The version-bearing key is the consumer's to build (this
 * package ships only the generic segment builders); `data` typically carries
 * the linked (id, version) pairs and any join detail.
 */
export type JoinEntityRow<T extends string, TPayload> = EntityRow<T> & {
  pk: JoinPartitionKey;
  sk: JoinSortKey;
  pk_reverse?: JoinPartitionKey;
  sk_reverse?: JoinSortKey;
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
