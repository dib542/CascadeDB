import { describe, expect, it } from 'vitest';
import { mintCreateEntity } from './baseFields.js';
import { isUuidV4, isUuidV7, mintIdempotencyKey } from './uuid.js';

describe('mintCreateEntity', () => {
  it('mints BaseEntityData with a generic EntityType and discards client id', () => {
    const now = new Date('2026-08-23T08:00:00.000Z');
    const entity = mintCreateEntity(
      {
        type: 'note',
        user_id: 'writer-1',
        id: 'should-be-discarded',
        idempotency_key: mintIdempotencyKey(),
      },
      now,
    );

    expect(entity.id).not.toBe('should-be-discarded');
    expect(isUuidV7(entity.id)).toBe(true);
    expect(entity.type).toBe('note');
    expect(entity.version).toBe(1);
    expect(entity.user_id).toBe('writer-1');
    expect(entity.created_at).toBe('2026-08-23T08:00:00.000Z');
    expect(entity.updated_at).toBe(entity.created_at);
    expect(entity.idempotency_key !== undefined && isUuidV4(entity.idempotency_key)).toBe(true);
    expect(entity.deleted).toBeUndefined();
  });
});
