import { describe, expect, it } from 'vitest';
import { datableFirstWrite, datableNextWrite } from './baseFields.ts';
import { nowDateString } from './primitives.ts';
import { uuidv4 } from './uuid.ts';

describe('datable base fields', () => {
  it('stamps date_created === date_updated on a first write', () => {
    const now = nowDateString(new Date('2026-08-23T08:00:00.000Z'));
    const data = datableFirstWrite({ type_version: 1, idempotency_id: uuidv4() }, now);
    expect(data.type_version).toBe(1);
    expect(data.date_created).toBe('2026-08-23T08:00:00.000Z');
    expect(data.date_updated).toBe(data.date_created);
  });

  it('carries date_created forward and moves date_updated on a next write', () => {
    const created = nowDateString(new Date('2026-08-23T08:00:00.000Z'));
    const updated = nowDateString(new Date('2026-08-24T09:30:00.000Z'));
    const next = datableNextWrite(
      { date_created: created },
      { type_version: 1, idempotency_id: uuidv4() },
      updated,
    );
    expect(next.date_created).toBe(created);
    expect(next.date_updated).toBe(updated);
  });
});
