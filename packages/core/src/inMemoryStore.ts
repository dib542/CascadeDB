import { ConditionalPutFailedError, ParentMissingError } from './store.js';
import type { EntityStore } from './store.js';
import type {
  Condition,
  EntityKey,
  QueryInput,
  QueryOutput,
  StoredItem,
  TransactWriteOp,
} from './types.js';

function itemKey(key: EntityKey): string {
  return `${key.pk}\0${key.sk}`;
}

function cloneItem(item: StoredItem): StoredItem {
  return structuredClone(item);
}

function hasAttribute(item: StoredItem | undefined, attribute: string): boolean {
  return item !== undefined && Object.prototype.hasOwnProperty.call(item, attribute);
}

function resolveName(token: string, names: Record<string, string> | undefined): string {
  if (!token.startsWith('#')) {
    return token;
  }
  const resolved = names?.[token];
  if (resolved === undefined) {
    throw new Error(`missing expression attribute name ${token}`);
  }
  return resolved;
}

function resolveValue(token: string, values: Record<string, unknown> | undefined): unknown {
  if (!token.startsWith(':')) {
    throw new Error(`expected value placeholder, got ${token}`);
  }
  if (values === undefined || !Object.prototype.hasOwnProperty.call(values, token)) {
    throw new Error(`missing expression attribute value ${token}`);
  }
  return values[token];
}

function evaluateClause(
  item: StoredItem | undefined,
  clause: string,
  condition: Condition,
): boolean {
  const exists = /^attribute_exists\(([^)]+)\)$/.exec(clause);
  if (exists) {
    return hasAttribute(item, resolveName(exists[1]!.trim(), condition.expressionAttributeNames));
  }

  const notExists = /^attribute_not_exists\(([^)]+)\)$/.exec(clause);
  if (notExists) {
    return !hasAttribute(
      item,
      resolveName(notExists[1]!.trim(), condition.expressionAttributeNames),
    );
  }

  const equals = /^(\S+)\s*=\s*(\S+)$/.exec(clause);
  if (equals) {
    if (item === undefined) {
      return false;
    }
    const attribute = resolveName(equals[1]!, condition.expressionAttributeNames);
    const expected = resolveValue(equals[2]!, condition.expressionAttributeValues);
    return item[attribute] === expected;
  }

  throw new Error(`unsupported condition expression: ${clause}`);
}

export function evaluateCondition(item: StoredItem | undefined, condition: Condition): boolean {
  const clauses = condition.conditionExpression.split(/\s+AND\s+/i).map((part) => part.trim());
  return clauses.every((clause) => evaluateClause(item, clause, condition));
}

export class InMemoryEntityStore implements EntityStore {
  private readonly items = new Map<string, StoredItem>();

  async get(key: EntityKey): Promise<StoredItem | undefined> {
    const item = this.items.get(itemKey(key));
    return item === undefined ? undefined : cloneItem(item);
  }

  async put(item: StoredItem, condition?: Condition): Promise<void> {
    const key = { pk: item.pk, sk: item.sk };
    const existing = this.items.get(itemKey(key));
    if (condition !== undefined && !evaluateCondition(existing, condition)) {
      throw new ConditionalPutFailedError(key);
    }
    this.items.set(itemKey(key), cloneItem(item));
  }

  async transactWrite(ops: readonly TransactWriteOp[]): Promise<void> {
    const snapshots: Array<{ key: string; item: StoredItem | undefined }> = [];

    for (const op of ops) {
      if (op.type === 'conditionCheck') {
        const existing = this.items.get(itemKey(op.key));
        if (!evaluateCondition(existing, op)) {
          throw new ParentMissingError(op.key);
        }
        continue;
      }

      const key = op.type === 'put' ? { pk: op.item.pk, sk: op.item.sk } : op.key;
      const existing = this.items.get(itemKey(key));
      if (op.conditionExpression !== undefined) {
        const ok = evaluateCondition(existing, {
          conditionExpression: op.conditionExpression,
          expressionAttributeNames: op.expressionAttributeNames,
          expressionAttributeValues: op.expressionAttributeValues,
        });
        if (!ok) {
          throw new ConditionalPutFailedError(key);
        }
      }
      snapshots.push({
        key: itemKey(key),
        item: existing === undefined ? undefined : cloneItem(existing),
      });
    }

    try {
      for (const op of ops) {
        if (op.type === 'conditionCheck') {
          continue;
        }
        if (op.type === 'put') {
          this.items.set(itemKey({ pk: op.item.pk, sk: op.item.sk }), cloneItem(op.item));
          continue;
        }
        this.items.delete(itemKey(op.key));
      }
    } catch (error) {
      for (const snapshot of snapshots) {
        if (snapshot.item === undefined) {
          this.items.delete(snapshot.key);
        } else {
          this.items.set(snapshot.key, snapshot.item);
        }
      }
      throw error;
    }
  }

  async query(input: QueryInput): Promise<QueryOutput> {
    const matching: StoredItem[] = [];
    for (const item of this.items.values()) {
      if (item.pk !== input.pk) {
        continue;
      }
      if (input.skBeginsWith !== undefined && !item.sk.startsWith(input.skBeginsWith)) {
        continue;
      }
      if (input.skBetween !== undefined) {
        const [from, to] = input.skBetween;
        if (item.sk < from || item.sk > to) {
          continue;
        }
      }
      matching.push(cloneItem(item));
    }

    matching.sort((left, right) => {
      if (left.sk < right.sk) {
        return -1;
      }
      if (left.sk > right.sk) {
        return 1;
      }
      return 0;
    });

    if (input.scanIndexForward === false) {
      matching.reverse();
    }

    let start = 0;
    if (input.exclusiveStartKey !== undefined) {
      const startKey = itemKey(input.exclusiveStartKey);
      const index = matching.findIndex((item) => itemKey(item) === startKey);
      start = index === -1 ? matching.length : index + 1;
    }

    const limited =
      input.limit === undefined
        ? matching.slice(start)
        : matching.slice(start, start + input.limit);
    const last = limited.at(-1);
    const result: QueryOutput = { items: limited };
    if (last !== undefined && start + limited.length < matching.length) {
      result.lastEvaluatedKey = { pk: last.pk, sk: last.sk };
    }
    return result;
  }
}
