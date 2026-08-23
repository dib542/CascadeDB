import { describe, expect, it } from 'vitest';
import { nowDateString } from './primitives.js';

describe('nowDateString', () => {
  it('emits an ISO-8601 millisecond timestamp ending in Z', () => {
    const iso = nowDateString(new Date('2026-08-23T08:00:00.000Z'));
    expect(iso).toBe('2026-08-23T08:00:00.000Z');
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });
});
