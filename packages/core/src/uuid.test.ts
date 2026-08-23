import { describe, expect, it } from 'vitest';
import {
  assertIdempotencyKey,
  isUuidV4,
  isUuidV7,
  mintCreateId,
  mintEntityId,
  mintIdempotencyKey,
} from './uuid.js';

describe('uuid', () => {
  it('mints time-sortable UUIDv7 entity ids', () => {
    const first = mintEntityId();
    const second = mintEntityId();
    expect(isUuidV7(first)).toBe(true);
    expect(isUuidV7(second)).toBe(true);
    expect(first).not.toBe(second);
  });

  it('mints UUIDv4 idempotency keys', () => {
    const key = mintIdempotencyKey();
    expect(isUuidV4(key)).toBe(true);
    expect(isUuidV7(key)).toBe(false);
    expect(() => assertIdempotencyKey(key)).not.toThrow();
    expect(() => assertIdempotencyKey('not-a-uuid')).toThrow(/UUIDv4/);
  });

  it('discards a client-supplied id on first write', () => {
    const minted = mintCreateId('client-chose-this');
    expect(minted).not.toBe('client-chose-this');
    expect(isUuidV7(minted)).toBe(true);
  });
});
