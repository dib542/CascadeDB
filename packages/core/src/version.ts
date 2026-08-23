import type { EntityKey } from './types.js';

export const VERSION_PAD_WIDTH = 10;

export const VERSION_LATEST_SK = 'VERSION-latest';

export function padVersion(version: number): string {
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`version must be an integer >= 1, got ${String(version)}`);
  }
  return String(version).padStart(VERSION_PAD_WIDTH, '0');
}

/** Canonical immutable snapshot sort key: `VERSION-{padded}`. */
export function versionSortKey(version: number): string {
  return `VERSION-${padVersion(version)}`;
}

/** OCC: writes store `current + 1`. Create treats current as 0. */
export function nextVersion(current: number): number {
  if (!Number.isInteger(current) || current < 0) {
    throw new Error(`current version must be an integer >= 0, got ${String(current)}`);
  }
  return current + 1;
}

export function versionedKeys(
  pk: string,
  version: number,
): {
  latest: EntityKey;
  canonical: EntityKey;
} {
  return {
    latest: { pk, sk: VERSION_LATEST_SK },
    canonical: { pk, sk: versionSortKey(version) },
  };
}
