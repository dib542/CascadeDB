/**
 * In-memory `EntityStore` for unit tests. It mirrors the production semantics a
 * DynamoDB-backed store must honour — condition checks, conditional-Put OCC,
 * and the same declarative `UpdateSpec` application — over a plain `Map`.
 *
 * It deliberately does NOT translate sparse flags (`encodeSparseFlags` /
 * `decodeSparseFlags`): tests assert against `is_*: true` directly, so the mock
 * keeps values exactly as written. Rows are cloned in and out so a caller
 * cannot mutate stored state through a returned reference — the one behaviour a
 * `Map` would otherwise leak that a real store never does.
 */
import {
  ConditionalPutFailedError,
  ParentMissingError,
  type EntityQuery,
  type EntityStore,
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

export class InMemoryEntityStore implements EntityStore {
  private readonly rows = new Map<string, Record<string, unknown>>();

  constructor(seed: ReadonlyArray<Record<string, unknown>> = []) {
    for (const item of seed) this.rows.set(keyOf(item), clone(item));
  }

  async get(key: EntityKey): Promise<Record<string, unknown> | null> {
    const item = this.rows.get(keyOf(key));
    return item === undefined ? null : clone(item);
  }

  async put(item: Record<string, unknown>): Promise<void> {
    this.rows.set(keyOf(item), clone(item));
  }

  async transactWrite({
    puts,
    conditionChecks = [],
    updates = [],
  }: TransactWriteArgs): Promise<void> {
    if (puts.length === 0 && conditionChecks.length === 0 && updates.length === 0) return;

    // Evaluate every condition before any write, matching DynamoDB's
    // all-or-nothing semantics: the transaction cancels without a partial apply.
    const missing: EntityKey[] = [];
    for (const key of conditionChecks) {
      if (!this.rows.has(keyOf(key))) missing.push(key);
    }
    if (missing.length > 0) throw new ParentMissingError(missing);

    for (const { item, conditionExpression } of puts) {
      if (conditionExpression === undefined) continue;
      if (!NOT_EXISTS_CONDITIONS.has(conditionExpression)) {
        throw new Error(
          `InMemoryEntityStore: unsupported ConditionExpression "${conditionExpression}"`,
        );
      }
      if (this.rows.has(keyOf(item))) {
        throw new ConditionalPutFailedError(
          `Conditional Put failed for pk=${String(item.pk)}, sk=${String(item.sk)}`,
        );
      }
    }

    for (const { item } of puts) this.rows.set(keyOf(item), clone(item));

    // Apply aggregate updates with the same declarative order a real store
    // uses: seed identity attributes once, bump counters (creating the row and
    // attribute at 0 first), then overwrite plain sets.
    for (const spec of updates) {
      const mapKey = keyOf(spec.key);
      const row = this.rows.get(mapKey) ?? { ...spec.key };
      for (const [attr, value] of Object.entries(spec.setIfNotExists ?? {})) {
        if (row[attr] === undefined) row[attr] = value;
      }
      for (const [attr, value] of Object.entries(spec.add ?? {})) {
        row[attr] = (typeof row[attr] === 'number' ? (row[attr] as number) : 0) + value;
      }
      for (const [attr, value] of Object.entries(spec.set ?? {})) {
        row[attr] = value;
      }
      this.rows.set(mapKey, row);
    }
  }

  async query({
    pk,
    skBeginsWith,
    scanIndexForward,
    limit,
  }: EntityQuery): Promise<Array<Record<string, unknown>>> {
    const matches: Array<Record<string, unknown>> = [];
    for (const item of this.rows.values()) {
      if (item.pk !== pk) continue;
      if (skBeginsWith !== undefined && !String(item.sk).startsWith(skBeginsWith)) continue;
      matches.push(clone(item));
    }
    matches.sort((a, b) => String(a.sk).localeCompare(String(b.sk)));
    if (scanIndexForward === false) matches.reverse();
    return typeof limit === 'number' ? matches.slice(0, limit) : matches;
  }
}

/** Convenience factory mirroring the seed-array constructor. */
export function createInMemoryEntityStore(
  seed: ReadonlyArray<Record<string, unknown>> = [],
): InMemoryEntityStore {
  return new InMemoryEntityStore(seed);
}
