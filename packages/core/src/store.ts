import type {
  Condition,
  EntityKey,
  QueryInput,
  QueryOutput,
  StoredItem,
  TransactConditionCheck,
  TransactWriteOp,
} from './types.js';
import { nextVersion, versionedKeys } from './version.js';

export type EntityStore = {
  get(key: EntityKey): Promise<StoredItem | undefined>;
  put(item: StoredItem, condition?: Condition): Promise<void>;
  transactWrite(ops: readonly TransactWriteOp[]): Promise<void>;
  query(input: QueryInput): Promise<QueryOutput>;
};

export class ParentMissingError extends Error {
  override readonly name = 'ParentMissingError';
  readonly key: EntityKey;

  constructor(key: EntityKey) {
    super(`Parent missing: ${key.pk} ${key.sk}`);
    this.key = key;
  }
}

export class ConditionalPutFailedError extends Error {
  override readonly name = 'ConditionalPutFailedError';
  readonly key: EntityKey;

  constructor(key: EntityKey) {
    super(`Conditional put failed: ${key.pk} ${key.sk}`);
    this.key = key;
  }
}

export type UpdateExpressionParts = {
  UpdateExpression: string;
  ExpressionAttributeNames: Record<string, string>;
  ExpressionAttributeValues?: Record<string, unknown>;
};

/**
 * Builds a Dynamo UpdateItem expression. `undefined` values become REMOVE
 * (sparse attributes disappear). All names are placeholder-aliased.
 */
export function buildUpdateExpression(attributes: Record<string, unknown>): UpdateExpressionParts {
  const entries = Object.entries(attributes);
  if (entries.length === 0) {
    throw new Error('buildUpdateExpression requires at least one attribute');
  }

  const setParts: string[] = [];
  const removeParts: string[] = [];
  const names: Record<string, string> = {};
  const values: Record<string, unknown> = {};

  for (const [key, value] of entries) {
    const nameToken = `#${key}`;
    names[nameToken] = key;
    if (value === undefined) {
      removeParts.push(nameToken);
      continue;
    }
    const valueToken = `:${key}`;
    values[valueToken] = value;
    setParts.push(`${nameToken} = ${valueToken}`);
  }

  const clauses: string[] = [];
  if (setParts.length > 0) {
    clauses.push(`SET ${setParts.join(', ')}`);
  }
  if (removeParts.length > 0) {
    clauses.push(`REMOVE ${removeParts.join(', ')}`);
  }

  const parts: UpdateExpressionParts = {
    UpdateExpression: clauses.join(' '),
    ExpressionAttributeNames: names,
  };
  if (Object.keys(values).length > 0) {
    parts.ExpressionAttributeValues = values;
  }
  return parts;
}

export function occVersionCondition(expectedVersion: number): Condition {
  return {
    conditionExpression: '#version = :expectedVersion',
    expressionAttributeNames: { '#version': 'version' },
    expressionAttributeValues: { ':expectedVersion': expectedVersion },
  };
}

export function parentExistsCheck(key: EntityKey): TransactConditionCheck {
  return {
    type: 'conditionCheck',
    key,
    conditionExpression: 'attribute_exists(pk)',
  };
}

/**
 * Companion `VERSION-latest` plus canonical `VERSION-{padded}`.
 * Create: `expectedCurrentVersion` is 0. Update: OCC on latest, then +1.
 */
export function versionedWriteItems(
  pk: string,
  entity: Record<string, unknown> & { version: number },
  expectedCurrentVersion: number,
): readonly TransactWriteOp[] {
  const writtenVersion = nextVersion(expectedCurrentVersion);
  if (entity.version !== writtenVersion) {
    throw new Error(
      `entity.version must be ${String(writtenVersion)} (expectedCurrentVersion + 1)`,
    );
  }

  const keys = versionedKeys(pk, writtenVersion);
  const canonical: TransactWriteOp = {
    type: 'put',
    item: { ...entity, ...keys.canonical },
    conditionExpression: 'attribute_not_exists(pk)',
  };

  if (expectedCurrentVersion === 0) {
    return [
      canonical,
      {
        type: 'put',
        item: { ...entity, ...keys.latest },
        conditionExpression: 'attribute_not_exists(pk)',
      },
    ];
  }

  const occ = occVersionCondition(expectedCurrentVersion);
  return [
    canonical,
    {
      type: 'put',
      item: { ...entity, ...keys.latest },
      conditionExpression: occ.conditionExpression,
      expressionAttributeNames: occ.expressionAttributeNames,
      expressionAttributeValues: occ.expressionAttributeValues,
    },
  ];
}
