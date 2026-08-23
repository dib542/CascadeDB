/**
 * Sparse flags are present only when true. `false` is never stored.
 * Dynamo representation is Number 1, or the attribute is absent.
 */
export type SparseFlag = true | undefined;

export function sparseFlag(value: boolean | undefined): SparseFlag {
  return value === true ? true : undefined;
}

export function sparseFlagToDynamoN(value: SparseFlag): 1 | undefined {
  return value === true ? 1 : undefined;
}

export function sparseFlagFromDynamoN(value: number | undefined): SparseFlag {
  return value === 1 ? true : undefined;
}
