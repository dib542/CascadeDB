import { describe, expect, it } from 'vitest';
import { sparseFlag, sparseFlagFromDynamoN, sparseFlagToDynamoN } from './sparseFlags.js';

describe('sparseFlag', () => {
  it('stores true and drops every other value', () => {
    expect(sparseFlag(true)).toBe(true);
    expect(sparseFlag(false)).toBeUndefined();
    expect(sparseFlag(undefined)).toBeUndefined();
  });

  it('maps to Dynamo N:1 or absent', () => {
    expect(sparseFlagToDynamoN(true)).toBe(1);
    expect(sparseFlagToDynamoN(undefined)).toBeUndefined();
    expect(sparseFlagFromDynamoN(1)).toBe(true);
    expect(sparseFlagFromDynamoN(undefined)).toBeUndefined();
    expect(sparseFlagFromDynamoN(0)).toBeUndefined();
  });
});
