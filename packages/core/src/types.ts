export type EntityKey = {
  pk: string;
  sk: string;
};

export type StoredItem = EntityKey & Record<string, unknown>;

export type Condition = {
  conditionExpression: string;
  expressionAttributeNames?: Record<string, string>;
  expressionAttributeValues?: Record<string, unknown>;
};

export type QueryInput = {
  pk: string;
  skBeginsWith?: string;
  skBetween?: readonly [from: string, to: string];
  limit?: number;
  exclusiveStartKey?: EntityKey;
  scanIndexForward?: boolean;
};

export type QueryOutput<T extends StoredItem = StoredItem> = {
  items: T[];
  lastEvaluatedKey?: EntityKey;
};

export type TransactConditionCheck = {
  type: 'conditionCheck';
  key: EntityKey;
} & Condition;

export type TransactPut = {
  type: 'put';
  item: StoredItem;
} & Partial<Condition>;

export type TransactDelete = {
  type: 'delete';
  key: EntityKey;
} & Partial<Condition>;

export type TransactWriteOp = TransactConditionCheck | TransactPut | TransactDelete;
