import { describe, expect, it } from 'vitest';
import { decodeSparseFlags, encodeSparseFlags, SPARSE_FLAG_TRUE_NUMBER } from './sparseFlags.ts';

describe('sparse-flag boundary', () => {
  it('encodes every is_* flag to the stored number and leaves others alone', () => {
    const encoded = encodeSparseFlags({
      pk: 'USER-w',
      type: 'USER',
      is_latest: true,
      is_type_user: true,
    });
    expect(encoded).toEqual({
      pk: 'USER-w',
      type: 'USER',
      is_latest: SPARSE_FLAG_TRUE_NUMBER,
      is_type_user: SPARSE_FLAG_TRUE_NUMBER,
    });
  });

  it('drops absent flags and round-trips through decode', () => {
    const item = { pk: 'USER-w', is_latest: true, is_deleted: undefined };
    const encoded = encodeSparseFlags(item);
    expect('is_deleted' in encoded ? encoded.is_deleted : undefined).toBeUndefined();
    expect(decodeSparseFlags(encoded)).toEqual({ pk: 'USER-w', is_latest: true });
  });

  it('rejects a non-true is_* value on encode and a non-1 value on decode', () => {
    expect(() => encodeSparseFlags({ is_latest: false })).toThrow(/true\|undefined/);
    expect(() => decodeSparseFlags({ is_latest: 2 })).toThrow(/1\|undefined/);
  });
});
