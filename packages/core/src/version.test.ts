import { describe, expect, it } from 'vitest';
import {
  nextVersion,
  padVersion,
  VERSION_LATEST_SK,
  versionSortKey,
  versionedKeys,
} from './version.js';

describe('padVersion', () => {
  it('left-pads to 10 digits so versions sort lexicographically', () => {
    expect(padVersion(1)).toBe('0000000001');
    expect(padVersion(12)).toBe('0000000012');
    expect(padVersion(1_000_000_000)).toBe('1000000000');
    expect(versionSortKey(2) < versionSortKey(10)).toBe(true);
  });

  it('rejects non-positive and non-integer versions', () => {
    expect(() => padVersion(0)).toThrow(/integer >= 1/);
    expect(() => padVersion(1.5)).toThrow(/integer >= 1/);
  });
});

describe('nextVersion', () => {
  it('implements OCC +1 from 0 on create', () => {
    expect(nextVersion(0)).toBe(1);
    expect(nextVersion(1)).toBe(2);
  });
});

describe('versionedKeys', () => {
  it('pairs VERSION-latest companion with canonical VERSION-{padded}', () => {
    expect(versionedKeys('USER#writer', 3)).toEqual({
      latest: { pk: 'USER#writer', sk: VERSION_LATEST_SK },
      canonical: { pk: 'USER#writer', sk: 'VERSION-0000000003' },
    });
  });
});
