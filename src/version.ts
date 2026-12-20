import type { EntityKey } from './types.ts';

/**
 * Versioned rows key on zero-padded version numbers because DynamoDB sorts
 * string sort keys byte-wise (UTF-8). Without padding, a key ending in version
 * `10` would sort before one ending in `2`, because at the first differing byte
 * '1' (0x31) < '2' (0x32). Padding makes lexical order match numeric order.
 *
 * The canonical sort key pads (`VERSION-{padded}`); the latest companion stays
 * the literal `VERSION-latest` and sorts after every padded canonical because
 * 'l' (0x6c) > '9' (0x39). So a descending pk-sk query returns the companion
 * first, then the newest canonical.
 *
 * Eight digits allow 100M versions of one entity before the width matters —
 * well past anything realistic.
 */
export const VERSION_SK_PAD_WIDTH = 8;

export const VERSION_LATEST_SK = 'VERSION-latest';

/** The latest-companion sort key type: the `'VERSION-latest'` literal. */
export type VersionLatestSortKey = typeof VERSION_LATEST_SK;

// Advisory brand: the padded form flows through function boundaries so a slot
// that must hold a padded value cannot accept a raw number's `toString()`. A
// template-literal substitution erases the brand back to plain string, so the
// signal lives at this helper's boundary — where the "I forgot to pad" mistake
// would actually happen.
declare const paddedVersionBrand: unique symbol;
export type PaddedNumberString = string & { readonly [paddedVersionBrand]: true };

/**
 * A canonical sort key: `VERSION-` followed by the zero-padded version. This is
 * the padded shape `versionSortKey` produces — not `VERSION-${number}`, which a
 * padded value like `VERSION-00000001` does not satisfy.
 */
export type VersionSortKey = `VERSION-${PaddedNumberString}`;

export function padVersion(version: number): PaddedNumberString {
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`version must be an integer >= 1, got ${String(version)}`);
  }
  return version.toString().padStart(VERSION_SK_PAD_WIDTH, '0') as PaddedNumberString;
}

/** Canonical, immutable snapshot sort key for a version: `VERSION-{padded}`. */
export function versionSortKey(version: number): VersionSortKey {
  return `VERSION-${padVersion(version)}`;
}

/** OCC increment: a write stores `current + 1`. A first write treats current as 0. */
export function nextVersion(current: number): number {
  if (!Number.isInteger(current) || current < 0) {
    throw new Error(`current version must be an integer >= 0, got ${String(current)}`);
  }
  return current + 1;
}

/** The canonical + latest key pair a versioned write touches for one version. */
export function versionedKeys(
  pk: string,
  version: number,
): {
  latest: EntityKey & { sk: VersionLatestSortKey };
  canonical: EntityKey & { sk: VersionSortKey };
} {
  return {
    latest: { pk, sk: VERSION_LATEST_SK },
    canonical: { pk, sk: versionSortKey(version) },
  };
}
