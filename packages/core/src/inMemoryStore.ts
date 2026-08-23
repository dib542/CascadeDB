/**
 * In-memory `EntityStoreDriver` for unit tests, wrapped by `createEntityStore`
 * into a real `EntityStore`. The driver mirrors the transaction semantics a
 * DynamoDB-backed driver must honour — condition checks, conditional-Put OCC,
 * one action per item, and the declarative `UpdateSpec` application — over a
 * plain `Map`.
 *
 * The driver is sparse-flag-agnostic. `createEntityStore` encodes on the way in
 * and decodes on the way out, so the driver only ever sees and stores the
 * encoded form (an `is_*` flag is `1`, never `true`). Tests that want to prove
 * the boundary read the driver directly for the encoded row and the wrapped
 * store for the decoded one.
 *
 * Rows are cloned in and out so a caller cannot mutate stored state through a
 * returned reference — the one behaviour a `Map` would otherwise leak that a
 * real store never does.
 */
import { encodeSparseFlags } from './sparseFlags.js';
import {
  ConditionalPutFailedError,
  createEntityStore,
  ParentMissingError,
  type EntityQuery,
  type EntityStore,
  type EntityStoreDriver,
  type TransactWriteArgs,
} from './store.js';
import type { EntityKey } from './types.js';

function keyOf(item: Record<string, unknown>): string {
  return `${String(item.pk)}\u0000${String(item.sk)}`;
}

function clone(item: Record<string, unknown>): Record<string, unknown> {
  return structuredClone(item);
}

// The only Put conditions the store issues today are optimistic-concurrency
// existence guards. Both forms are equivalent for our single-item Puts (pk and
// sk are always set together), so one composite-key existence check covers both.
const NOT_EXISTS_CONDITIONS = new Set([
  'attribute_not_exists(pk)',
  'attribute_not_exists(pk) AND attribute_not_exists(sk)',
]);

/**
 * A raw in-memory driver. `seed` rows are stored as given, so a caller that
 * wants the driver to hold application-form (decoded) `is_*: true` rows must
 * encode them first — `createInMemoryEntityStore` does this at its boundary.
 */
export function createInMemoryStoreDriver(
  seed: ReadonlyArray<Record<string, unknown>> = [],
): EntityStoreDriver {
  const rows = new Map<string, Record<string, unknown>>();
  for (const item of seed) rows.set(keyOf(item), clone(item));

  return {
    async get(key: EntityKey) {
      const item = rows.get(keyOf(key));
      return item === undefined ? null : clone(item);
    },

    async put(item) {
      rows.set(keyOf(item), clone(item));
    },

    async transactWrite({ puts, conditionChecks = [], updates = [] }: TransactWriteArgs) {
      if (puts.length === 0 && conditionChecks.length === 0 && updates.length === 0) return;

      // DynamoDB rejects a transaction that targets one item more than once
      // (ValidationException). Model that here, across every action kind, before
      // evaluating anything else.
      const targeted = [
        ...conditionChecks.map(keyOf),
        ...puts.map((put) => keyOf(put.item)),
        ...updates.map((update) => keyOf(update.key)),
      ];
      const seen = new Set<string>();
      for (const target of targeted) {
        if (seen.has(target)) {
          throw new Error('transactWrite cannot include multiple operations on one item (pk/sk)');
        }
        seen.add(target);
      }

      // Evaluate every condition before any write, matching DynamoDB's
      // all-or-nothing semantics: the transaction cancels without a partial apply.
      const missing: EntityKey[] = [];
      for (const key of conditionChecks) {
        if (!rows.has(keyOf(key))) missing.push(key);
      }
      if (missing.length > 0) throw new ParentMissingError(missing);

      for (const { item, conditionExpression } of puts) {
        if (conditionExpression === undefined) continue;
        if (!NOT_EXISTS_CONDITIONS.has(conditionExpression)) {
          throw new Error(
            `InMemoryEntityStore: unsupported ConditionExpression "${conditionExpression}"`,
          );
        }
        if (rows.has(keyOf(item))) {
          throw new ConditionalPutFailedError(
            `Conditional Put failed for pk=${String(item.pk)}, sk=${String(item.sk)}`,
          );
        }
      }

      for (const { item } of puts) rows.set(keyOf(item), clone(item));

      // Apply updates in the same order `buildUpdateExpression` emits — SET
      // (the `setIfNotExists` seeds, then the `set` overwrites) then ADD (the
      // counter bumps, creating the row and attribute at 0 first).
      for (const spec of updates) {
        const mapKey = keyOf(spec.key);
        const row = rows.get(mapKey) ?? { ...spec.key };
        for (const [attr, value] of Object.entries(spec.setIfNotExists ?? {})) {
          if (row[attr] === undefined) row[attr] = value;
        }
        for (const [attr, value] of Object.entries(spec.set ?? {})) {
          row[attr] = value;
        }
        for (const [attr, value] of Object.entries(spec.add ?? {})) {
          row[attr] = (typeof row[attr] === 'number' ? (row[attr] as number) : 0) + value;
        }
        rows.set(mapKey, row);
      }
    },

    async query({ pk, skBeginsWith, scanIndexForward, limit }: EntityQuery) {
      const matches: Array<Record<string, unknown>> = [];
      for (const item of rows.values()) {
        if (item.pk !== pk) continue;
        if (skBeginsWith !== undefined && !String(item.sk).startsWith(skBeginsWith)) continue;
        matches.push(clone(item));
      }
      matches.sort((a, b) => String(a.sk).localeCompare(String(b.sk)));
      if (scanIndexForward === false) matches.reverse();
      return typeof limit === 'number' ? matches.slice(0, limit) : matches;
    },
  };
}

/**
 * An in-memory `EntityStore` for tests: the raw driver wrapped by
 * `createEntityStore`, so the sparse-flag boundary applies exactly as it does
 * for a real backend. `seed` rows are in application form (`is_*: true`); they
 * are encoded before they reach the driver.
 */
export function createInMemoryEntityStore(
  seed: ReadonlyArray<Record<string, unknown>> = [],
): EntityStore {
  return createEntityStore(createInMemoryStoreDriver(seed.map((row) => encodeSparseFlags(row))));
}
