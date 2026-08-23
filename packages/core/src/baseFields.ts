import { nowIso } from './primitives.js';
import type { SparseFlag } from './sparseFlags.js';
import { assertIdempotencyKey, mintCreateId } from './uuid.js';

export const BASE_FIELD = {
  id: 'id',
  type: 'type',
  version: 'version',
  created_at: 'created_at',
  updated_at: 'updated_at',
  user_id: 'user_id',
  deleted: 'deleted',
  idempotency_key: 'idempotency_key',
} as const;

export type BaseField = (typeof BASE_FIELD)[keyof typeof BASE_FIELD];

/**
 * Shared persisted fields. `EntityType` is a consumer-owned string union.
 * This package does not define product entity types.
 */
export type BaseEntityData<EntityType extends string = string> = {
  id: string;
  type: EntityType;
  version: number;
  created_at: string;
  updated_at: string;
  user_id: string;
  deleted?: SparseFlag;
  idempotency_key?: string;
};

export type CreateEntityInput<EntityType extends string = string> = {
  type: EntityType;
  user_id: string;
  /** Discarded on first write. Server mints a UUIDv7. */
  id?: string;
  idempotency_key?: string;
};

export function mintCreateEntity<EntityType extends string>(
  input: CreateEntityInput<EntityType>,
  now: Date = new Date(),
): BaseEntityData<EntityType> {
  const created_at = nowIso(now);
  const entity: BaseEntityData<EntityType> = {
    id: mintCreateId(input.id),
    type: input.type,
    version: 1,
    created_at,
    updated_at: created_at,
    user_id: input.user_id,
  };
  if (input.idempotency_key !== undefined) {
    assertIdempotencyKey(input.idempotency_key);
    entity.idempotency_key = input.idempotency_key;
  }
  return entity;
}
