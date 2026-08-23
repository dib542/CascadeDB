/**
 * Sparse-flag boundary.
 *
 * Hard rule across the store: any top-level row attribute whose name begins
 * with `is_` is a SparseFlag. In application code the value is `true |
 * undefined`; in DynamoDB it lands as `{ N: "1" }` or is absent. The two
 * functions below translate at the store boundary — a concrete `EntityStore`
 * runs every write through `encodeSparseFlags` and every read through
 * `decodeSparseFlags`, so the rest of a consumer keeps working with
 * `true | undefined`.
 *
 * Why a number, not a boolean? DynamoDB `AttributeDefinitions` accepts only
 * S / N / B for key attributes (BOOL cannot key an index). Encoding every
 * `is_*` the same way — whether or not it participates in an index — keeps the
 * rule trivially memorable: every flag is the same shape.
 *
 * Top-level only. Anything nested inside a `data` map is opaque to index key
 * schemas and round-trips as a native boolean, so it needs no translation.
 * The in-memory store (`inMemoryStore.ts`) deliberately skips this translation
 * so tests can assert against `is_*: true` directly.
 */
const SPARSE_FLAG_KEY_PATTERN = /^is_/;

export const SPARSE_FLAG_TRUE_NUMBER = 1;

/** A flag that is present only when true. `false` is never stored. */
export type SparseFlag = true | undefined;

/**
 * Rewrites every `is_*` attribute from `true` to the encoded number. Absent
 * (`undefined`) flags stay absent — that is what "sparse" means. Any other
 * value is a programming error and throws, because a stored `false` or a
 * string would silently defeat the index-key contract.
 */
export function encodeSparseFlags(item: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const key of Object.keys(item)) {
    if (!SPARSE_FLAG_KEY_PATTERN.test(key)) continue;
    const value = item[key];
    if (value === undefined) continue;
    if (value === true) {
      out ??= { ...item };
      out[key] = SPARSE_FLAG_TRUE_NUMBER;
      continue;
    }
    throw new Error(
      `encodeSparseFlags: ${key} must be true|undefined (got ${typeof value} ${JSON.stringify(
        value,
      )})`,
    );
  }
  return out ?? item;
}

/** Inverse of `encodeSparseFlags`: `{ N: "1" }` → `true`, absent → absent. */
export function decodeSparseFlags(item: Record<string, unknown>): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const key of Object.keys(item)) {
    if (!SPARSE_FLAG_KEY_PATTERN.test(key)) continue;
    const value = item[key];
    if (value === undefined) continue;
    if (value === SPARSE_FLAG_TRUE_NUMBER) {
      out ??= { ...item };
      out[key] = true;
      continue;
    }
    throw new Error(
      `decodeSparseFlags: ${key} must be ${SPARSE_FLAG_TRUE_NUMBER}|undefined (got ${typeof value} ${JSON.stringify(
        value,
      )})`,
    );
  }
  return out ?? item;
}
