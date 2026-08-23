import { describe, expect, it } from 'vitest';
import {
  nextVersion,
  padVersion,
  VERSION_LATEST_SK,
  VERSION_SK_PAD_WIDTH,
  versionedKeys,
  versionSortKey,
} from './version.js';

describe('padVersion', () => {
  it('left-pads to the configured width so versions sort lexicographically', () => {
    expect(padVersion(1)).toBe('00000001');
    expect(padVersion(12)).toBe('00000012');
    expect(padVersion(1)).toHaveLength(VERSION_SK_PAD_WIDTH);
    expect(versionSortKey(2) < versionSortKey(10)).toBe(true);
  });

  it('sorts every padded canonical before the latest companion', () => {
    // 'l' (0x6c) > '9' (0x39), so a descending sk query returns latest first.
    expect(versionSortKey(99999999) < VERSION_LATEST_SK).toBe(true);
  });

  it('rejects non-positive and non-integer versions', () => {
    expect(() => padVersion(0)).toThrow(/integer >= 1/);
    expect(() => padVersion(1.5)).toThrow(/integer >= 1/);
  });
});

describe('nextVersion', () => {
  it('implements OCC +1, treating a first write as current 0', () => {
    expect(nextVersion(0)).toBe(1);
    expect(nextVersion(1)).toBe(2);
    expect(() => nextVersion(-1)).toThrow(/integer >= 0/);
  });
});

describe('versionedKeys', () => {
  it('pairs the latest companion with the canonical padded key', () => {
    expect(versionedKeys('USER-writer', 3)).toEqual({
      latest: { pk: 'USER-writer', sk: VERSION_LATEST_SK },
      canonical: { pk: 'USER-writer', sk: 'VERSION-00000003' },
    });
  });
});
