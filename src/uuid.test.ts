import { describe, expect, it } from 'vitest';
import { isUuidv4, isUuidv7, mintFirstWriteId, uuidv4, uuidv7 } from './uuid.ts';

describe('uuid', () => {
  it('mints time-sortable UUIDv7 entity ids', () => {
    const first = uuidv7();
    const second = uuidv7();
    expect(isUuidv7(first)).toBe(true);
    expect(isUuidv7(second)).toBe(true);
    expect(first).not.toBe(second);
  });

  it('mints UUIDv4 idempotency keys distinct from v7', () => {
    const key = uuidv4();
    expect(isUuidv4(key)).toBe(true);
    expect(isUuidv7(key)).toBe(false);
  });

  it('narrows unknown values by version', () => {
    expect(isUuidv7('not-a-uuid')).toBe(false);
    expect(isUuidv4(42)).toBe(false);
    expect(isUuidv7(uuidv4())).toBe(false);
  });

  it('discards a client-supplied id on first write', () => {
    const minted = mintFirstWriteId('client-chose-this');
    expect(minted).not.toBe('client-chose-this');
    expect(isUuidv7(minted)).toBe(true);
  });
});
