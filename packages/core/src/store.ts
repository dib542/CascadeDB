/**
 * The thin store surface. Four operations — `get`, `put`, `transactWrite`,
 * pk-sk `query` — hide the underlying table so consumers unit-test against the
 * in-memory implementation (`inMemoryStore.ts`) and wire a DynamoDB-backed
 * implementation of the same interface in production. No product indexes live
 * here: a consumer that needs a GSI query adds it in its own layer.
 */
import { encodeSparseFlags } from './sparseFlags.js';
import type { EntityKey } from './types.js';
import { VERSION_LATEST_SK, versionSortKey } from './version.js';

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
 * if the condition is false at write time — the canonical use is
 * `attribute_not_exists(pk)` for optimistic concurrency on a versioned
 * canonical row.
 */
export type PutSpec = {
  item: Record<string, unknown>;
  conditionExpression?: string;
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

export type EntityStore = {
  get(key: EntityKey): Promise<Record<string, unknown> | null>;
  put(item: Record<string, unknown>): Promise<void>;
  transactWrite(args: TransactWriteArgs): Promise<void>;
  query(args: EntityQuery): Promise<Array<Record<string, unknown>>>;
};

/**
 * Translate an `UpdateSpec` into DynamoDB UpdateExpression params. Every
 * attribute is referenced through a generated `#name` placeholder so reserved
 * words (e.g. `type`) are always safe. `setIfNotExists` / `set` pass through
 * `encodeSparseFlags` first — the same boundary a Put takes — so an `is_*` flag
 * set on an aggregate row lands as the encoded number and round-trips through
 * `decodeSparseFlags` on read. `add` values are raw numbers, never flags.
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

  for (const [attr, value] of Object.entries(encodeSparseFlags(spec.setIfNotExists ?? {}))) {
    const { n, v } = ref(attr, value);
    setClauses.push(`${n} = if_not_exists(${n}, ${v})`);
  }
  for (const [attr, value] of Object.entries(encodeSparseFlags(spec.set ?? {}))) {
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
 * The two Puts a versioned write performs, sharing one partition:
 *   - canonical `VERSION-{padded}`, guarded by `attribute_not_exists(pk)` so a
 *     second writer racing the same version is rejected (→ ConditionalPutFailed
 *     → 409). Canonical rows are immutable once written.
 *   - `VERSION-latest`, written unconditionally with `is_latest`. Transaction
 *     atomicity means it only lands if the canonical Put's condition holds, so
 *     the companion never advances without its canonical snapshot.
 *
 * `row` is the fully built row minus its key; the version keys are spliced on
 * here so a caller states the version once.
 */
export function versionedPutSpecs(
  pk: string,
  row: Record<string, unknown>,
  version: number,
): [PutSpec, PutSpec] {
  return [
    {
      item: { ...row, pk, sk: versionSortKey(version) },
      conditionExpression: 'attribute_not_exists(pk)',
    },
    {
      item: { ...row, pk, sk: VERSION_LATEST_SK, is_latest: true },
    },
  ];
}
