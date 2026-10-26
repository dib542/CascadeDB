/**
 * The thin store surface. Four operations — `get`, `put`, `transactWrite`,
 * pk-sk `query` — hide the underlying table so consumers unit-test against the
 * in-memory implementation (`inMemoryStore.ts`) and wire a DynamoDB-backed
 * implementation of the same interface in production. No product indexes live
 * here: a consumer that needs a GSI query adds it in its own layer.
 *
 * A backend is written as an `EntityStoreDriver` and wrapped by
 * `createEntityStore`. The wrapper is the one place the sparse-flag boundary is
 * applied — encode on every write, decode on every read — so a driver stays
 * sparse-flag-agnostic and cannot skip the boundary. An `EntityStore` is
 * branded so it can only be obtained from `createEntityStore`; a hand-rolled
 * store object does not type-check.
 */
import type { DateString } from './primitives.js';
import { decodeSparseFlags, encodeSparseFlags } from './sparseFlags.js';
import type { EntityKey } from './types.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';
import type { VersionLatestSortKey, VersionSortKey } from './version.js';

export type EntityQuery = {
  pk: string;
  skBeginsWith?: string;
  // Default true (ascending sk). Set false for newest-first listings, which
  // return the `VERSION-latest` companion before the newest canonical.
  scanIndexForward?: boolean;
  limit?: number;
};

/**
 * Thrown by `transactWrite` when one or more parent condition checks fail — a
 * row the transaction was supposed to attest exists does not. `missing` lists
 * the failing keys in the order they were passed, so a consumer can map a
 * failure back to the parent it named (e.g. return 422 with the missing refs).
 */
export class ParentMissingError extends Error {
  readonly missing: ReadonlyArray<EntityKey>;

  constructor(missing: ReadonlyArray<EntityKey>) {
    super(`ParentMissing: ${missing.map((k) => `${k.pk}/${k.sk}`).join(', ')}`);
    this.name = 'ParentMissingError';
    this.missing = missing;
  }
}

/**
 * Thrown by `transactWrite` (or `put`) when a Put's ConditionExpression fails —
 * the optimistic-concurrency race where another writer already claimed the
 * canonical version this write was trying to write. Distinct from
 * `ParentMissingError` so a consumer can map it to a 409 (stale version)
 * instead of a 422 (parent missing).
 */
export class ConditionalPutFailedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConditionalPutFailedError';
  }
}

/**
 * A Put with an optional ConditionExpression. When set, the write is rejected
 * if the condition is false at write time. Canonical uses:
 *   - `attribute_not_exists(pk)` — optimistic concurrency on a versioned
 *     canonical row (write-once).
 *   - `attribute_not_exists(pk) OR #name = :value` — compare-and-swap on a
 *     companion pointer: replace it only if absent, or still the value the
 *     writer read. `expressionAttributeNames` / `expressionAttributeValues`
 *     bind the placeholders (a reserved-word-safe `#name`, and the `:value`).
 * Condition values are never sparse-flag-encoded — only the `item` is.
 */
export type PutSpec = {
  item: Record<string, unknown>;
  conditionExpression?: string;
  expressionAttributeNames?: Record<string, string>;
  expressionAttributeValues?: Record<string, unknown>;
};

/**
 * A declarative atomic update on one row, translated by a concrete store into a
 * DynamoDB UpdateExpression (and applied directly by the in-memory store). Used
 * for aggregate rows a plain Put cannot express:
 *   - add:            ADD each number (a negative subtracts).
 *   - setIfNotExists: SET attr = if_not_exists(attr, value) — first-write seed.
 *   - set:            SET attr = value — overwrite every time (e.g. date_updated).
 * An update with no condition always applies (an ADD on a missing item creates
 * it), so an update never cancels the transaction on its own.
 */
export type UpdateSpec = {
  key: EntityKey;
  add?: Record<string, number>;
  setIfNotExists?: Record<string, unknown>;
  set?: Record<string, unknown>;
};

export type TransactWriteArgs = {
  puts: ReadonlyArray<PutSpec>;
  // Each entry asserts an item exists at that key. If any fails, the whole
  // transaction is cancelled and a ParentMissingError names the failing keys.
  conditionChecks?: ReadonlyArray<EntityKey>;
  // Atomic aggregate updates that ride the same all-or-nothing transaction as
  // the puts, so a counter can never drift from the row that moved it.
  updates?: ReadonlyArray<UpdateSpec>;
};

/**
 * The raw persistence surface a backend implements: pk-sk I/O with the same
 * transaction semantics DynamoDB enforces (condition checks, conditional-Put
 * OCC, one action per item). A driver is sparse-flag-agnostic — it moves rows
 * exactly as given and never calls `encodeSparseFlags` / `decodeSparseFlags`.
 * `createEntityStore` wraps it and owns that boundary, so every driver gets it
 * for free and none can skip it. The in-memory driver lives in
 * `inMemoryStore.ts`; a DynamoDB driver delegates each method to the SDK.
 */
export type EntityStoreDriver = {
  get(key: EntityKey): Promise<Record<string, unknown> | null>;
  put(item: Record<string, unknown>): Promise<void>;
  transactWrite(args: TransactWriteArgs): Promise<void>;
  query(args: EntityQuery): Promise<Array<Record<string, unknown>>>;
};

// Brand carried only by stores built through `createEntityStore`. The symbol is
// module-private, so no code outside this file can name the key — a hand-rolled
// object cannot satisfy `EntityStore`, which forces construction through the
// factory and therefore through the sparse-flag boundary.
declare const entityStoreBrand: unique symbol;

// A raw `put` of a row whose sk is a version key is a mistake: versioned rows
// must go through `versionedPutSpecs`, so the canonical write is guarded and
// the latest companion is conditioned. When the item's sk is statically a
// version key, the parameter requires an un-constructible brand whose message
// names the fix, so the call fails to type-check. A non-version sk is untouched.
// Any sort key in the VERSION- family: the canonical padded key, the latest
// companion, or any statically VERSION-prefixed literal/template a caller might
// hand-write. A bare const or an inline literal widens to `string` and escapes
// this type match — the runtime guard below is the backstop for those.
type VersionKeySk = VersionSortKey | VersionLatestSortKey | `VERSION-${string}`;

type RejectVersionedPut<Item extends Record<string, unknown>> = Item extends { sk: infer S }
  ? S extends VersionKeySk
    ? Item & {
        readonly __cascade_use_versionedPutSpecs: 'a version sort key must be written via versionedPutSpecs, not put';
      }
    : Item
  : Item;

/**
 * The store contract. Data is append-only: a versioned entity moves forward by
 * minting a new canonical `VERSION-{padded}` snapshot and replacing the
 * `VERSION-latest` companion pointer — never by rewriting an existing
 * `VERSION-{padded}` payload (see `versionedPutSpecs`). A `put` or `transactWrite` of a
 * new latest companion is a pointer replacement carrying the newest snapshot,
 * not an in-place edit of any prior version. Do not read this API as "upsert
 * the current row".
 */
export type EntityStore = {
  readonly [entityStoreBrand]: true;
  get(key: EntityKey): Promise<Record<string, unknown> | null>;
  // Low-level upsert at one key: it replaces whatever is stored at `item.pk` /
  // `item.sk`. This is NOT a versioned write — an sk that is statically a
  // version key is a type error pointing at `versionedPutSpecs`, so a canonical
  // `VERSION-{padded}` snapshot is guarded against overwrite and a delete is a
  // new version carrying `is_deleted` rather than an in-place edit. Reserve
  // `put` for rows outside the versioned contract — e.g. an append-only row
  // written once at a unique key.
  put<Item extends Record<string, unknown>>(item: RejectVersionedPut<Item>): Promise<void>;
  transactWrite(args: TransactWriteArgs): Promise<void>;
  query(args: EntityQuery): Promise<Array<Record<string, unknown>>>;
};

// Encode every value that flows toward storage: each Put item, and the
// `set` / `setIfNotExists` maps of each update (an `add` is a raw number).
// This is the write half of the sparse-flag boundary; the driver then stores
// what it is given. Optional fields are copied only when present so the strict
// `exactOptionalPropertyTypes` shape is preserved.
function encodeTransactWriteArgs(args: TransactWriteArgs): TransactWriteArgs {
  const out: TransactWriteArgs = {
    puts: args.puts.map((put) => {
      // Only the item is encoded; the condition placeholders (names/values)
      // carry through untouched — a condition compares stored attributes such
      // as `date_updated`, never a sparse flag.
      const next: PutSpec = { item: encodeSparseFlags(put.item) };
      if (put.conditionExpression !== undefined) next.conditionExpression = put.conditionExpression;
      if (put.expressionAttributeNames !== undefined) {
        next.expressionAttributeNames = put.expressionAttributeNames;
      }
      if (put.expressionAttributeValues !== undefined) {
        next.expressionAttributeValues = put.expressionAttributeValues;
      }
      return next;
    }),
  };
  if (args.conditionChecks !== undefined) out.conditionChecks = args.conditionChecks;
  if (args.updates !== undefined) {
    out.updates = args.updates.map((update) => {
      const next: UpdateSpec = { key: update.key };
      if (update.setIfNotExists !== undefined) {
        next.setIfNotExists = encodeSparseFlags(update.setIfNotExists);
      }
      if (update.set !== undefined) next.set = encodeSparseFlags(update.set);
      if (update.add !== undefined) next.add = update.add;
      return next;
    });
  }
  return out;
}

// Runtime backstop for the type guard: a version sort key is `VERSION-latest`
// or `VERSION-<digits>`. It is matched the same way whether the static type saw
// it or not (bare const, widened literal, hand-built transactWrite item).
function isVersionSortKey(sk: unknown): boolean {
  return typeof sk === 'string' && /^VERSION-(?:latest|\d+)$/.test(sk);
}

// A version-key write is allowed only when it carries the versionedPutSpecs OCC
// guard (`attribute_not_exists(pk)`), which is how the canonical and latest
// puts are written. Anything else is a raw, unconditioned versioned write.
function isOccGuarded(conditionExpression: string | undefined): boolean {
  return (
    typeof conditionExpression === 'string' &&
    conditionExpression.includes('attribute_not_exists(pk)')
  );
}

const RAW_VERSIONED_WRITE =
  'a version sort key must be written via versionedPutSpecs, not a raw put/transactWrite';

/**
 * Wrap an `EntityStoreDriver` into an `EntityStore`, applying the sparse-flag
 * boundary in one place: encode on every write (`put`, and each Put item and
 * update map inside `transactWrite`), decode on every read (`get`, `query`).
 * `put` and `transactWrite` also reject a raw versioned write at runtime — the
 * backstop for version keys the type guard cannot see — naming
 * `versionedPutSpecs`. This is the only constructor of an `EntityStore`.
 */
export function createEntityStore(driver: EntityStoreDriver): EntityStore {
  // Built at the driver's (unbranded) shape, then cast on: the brand is a
  // compile-time phantom with no runtime value, and `put` carries the extra
  // version-key guard only on the public type, so the assertion goes through
  // `unknown`. This is the only place that assertion is made; the runtime shape
  // is identical.
  const store: EntityStoreDriver = {
    async get(key) {
      const row = await driver.get(key);
      return row === null ? null : decodeSparseFlags(row);
    },
    async put(item) {
      if (isVersionSortKey(item.sk)) {
        throw new Error(`${RAW_VERSIONED_WRITE} (put sk=${JSON.stringify(item.sk)})`);
      }
      await driver.put(encodeSparseFlags(item));
    },
    async transactWrite(args) {
      for (const put of args.puts) {
        if (isVersionSortKey(put.item.sk) && !isOccGuarded(put.conditionExpression)) {
          throw new Error(
            `${RAW_VERSIONED_WRITE} (transactWrite sk=${JSON.stringify(put.item.sk)})`,
          );
        }
      }
      await driver.transactWrite(encodeTransactWriteArgs(args));
    },
    async query(args) {
      const rows = await driver.query(args);
      return rows.map((row) => decodeSparseFlags(row));
    },
  };
  return store as unknown as EntityStore;
}

/**
 * Translate an `UpdateSpec` into DynamoDB UpdateExpression params. Every
 * attribute is referenced through a generated `#name` placeholder so reserved
 * words (e.g. `type`) are always safe. Clauses are emitted `SET` (the
 * `setIfNotExists` seeds, then the `set` overwrites) then `ADD` (the counter
 * bumps) — the order the in-memory driver applies too.
 *
 * This is a pure translator: it does NOT encode sparse flags. `createEntityStore`
 * has already encoded the `set` / `setIfNotExists` values by the time a driver
 * calls this, so encoding here would double-encode. `add` values are raw
 * numbers, never flags.
 */
export function buildUpdateExpression(spec: UpdateSpec): {
  UpdateExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues: Record<string, unknown>;
} {
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};
  const setClauses: string[] = [];
  const addClauses: string[] = [];
  let i = 0;

  const ref = (attr: string, value: unknown): { n: string; v: string } => {
    const n = `#a${i}`;
    const v = `:a${i}`;
    names[n] = attr;
    values[v] = value;
    i += 1;
    return { n, v };
  };

  for (const [attr, value] of Object.entries(spec.setIfNotExists ?? {})) {
    const { n, v } = ref(attr, value);
    setClauses.push(`${n} = if_not_exists(${n}, ${v})`);
  }
  for (const [attr, value] of Object.entries(spec.set ?? {})) {
    const { n, v } = ref(attr, value);
    setClauses.push(`${n} = ${v}`);
  }
  for (const [attr, value] of Object.entries(spec.add ?? {})) {
    const { n, v } = ref(attr, value);
    addClauses.push(`${n} ${v}`);
  }

  const parts: string[] = [];
  if (setClauses.length > 0) parts.push(`SET ${setClauses.join(', ')}`);
  if (addClauses.length > 0) parts.push(`ADD ${addClauses.join(', ')}`);

  return {
    UpdateExpression: parts.join(' '),
    ExpressionAttributeNames: names,
    ExpressionAttributeValues: values,
  };
}

/**
 * What the writer read for the `VERSION-latest` companion before this write:
 * `null` when it was absent (a first write), otherwise the companion's
 * `date_updated`. `versionedPutSpecs` conditions the latest Put on this, so the
 * companion is replaced only when it is still what the writer read (or absent).
 * VERSION-latest therefore never moves to a snapshot the writer did not build
 * on — it advances to the version being written and never regresses.
 */
export type SeenLatest = { readonly date_updated: DateString } | null;

/**
 * The two Puts a versioned write performs, sharing one partition. Data is
 * append-only: this is how an entity moves forward without ever rewriting an
 * existing version's payload.
 *   - canonical `VERSION-{padded}`: written once and never again. `padVersion`
 *     zero-pads the number to `VERSION_SK_PAD_WIDTH` (eight) digits — e.g.
 *     `VERSION-00000002` — so canonical keys sort in version order. The
 *     `attribute_not_exists(pk)` guard rejects a Put onto an existing version
 *     (→ ConditionalPutFailedError), so re-persisting the same version — or a
 *     racing second writer — cannot overwrite the stored snapshot. To change an
 *     entity, mint the next version; to delete it, mint a new version carrying
 *     `is_deleted`. Prior canonical rows stay exactly as written, for history.
 *   - `VERSION-latest`: the companion pointer to the newest snapshot. Its Put
 *     is conditioned on `seenLatest` — the companion the writer read before
 *     this write. It lands only when the pointer is absent, or still that same
 *     one (compare-and-swap on `date_updated`), so a stale writer whose read is
 *     out of date is rejected and VERSION-latest never moves backwards to an
 *     older snapshot. Transaction atomicity means it only lands if the
 *     canonical Put's guard also holds, so the pointer never advances without
 *     its canonical snapshot.
 *
 * `row` is the fully built row minus its key (it must carry `date_updated`, the
 * attribute the companion compare-and-swap reads); the version keys are spliced
 * on here so a caller states the version once. `seenLatest` is `null` for a
 * first write (the writer read no companion) or the `date_updated` it read.
 */
export function versionedPutSpecs(
  pk: string,
  row: Record<string, unknown>,
  version: number,
  seenLatest: SeenLatest,
): [PutSpec, PutSpec] {
  const canonical: PutSpec = {
    item: { ...row, pk, sk: versionSortKey(version) },
    conditionExpression: 'attribute_not_exists(pk)',
  };

  const latestItem = { ...row, pk, sk: VERSION_LATEST_SK, is_latest: true };
  const latest: PutSpec =
    seenLatest === null
      ? { item: latestItem, conditionExpression: 'attribute_not_exists(pk)' }
      : {
          item: latestItem,
          conditionExpression: 'attribute_not_exists(pk) OR #latest_seen = :latest_seen',
          expressionAttributeNames: { '#latest_seen': 'date_updated' },
          expressionAttributeValues: { ':latest_seen': seenLatest.date_updated },
        };

  return [canonical, latest];
}
