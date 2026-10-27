import type { DateString, UUIDv4 } from './primitives.ts';

/**
 * Base payload contracts — the fields every entity `data` carries, independent
 * of the product shape wrapped around them. A consumer's payload type extends
 * one of these; the store reads `type_version` / `idempotency_id` / dates off
 * the row, and these contracts keep the payload and the row in agreement.
 *
 * `type` is deliberately absent: it is a top-level row attribute stamped when a
 * row is built, never part of the client-facing payload.
 */

/** Universal: every persisted payload carries these. */
export type BaseEntityData = {
  type_version: number;
  idempotency_id: UUIDv4;
  is_deleted?: true;
};

/**
 * Versioned payloads additionally carry the client-stamped date pair. Joins use
 * `BaseEntityData` directly — they are written as side effects with no
 * user-supplied clock, so the row-level dates the store stamps cover audit.
 */
export type DatableEntityData = BaseEntityData & {
  date_created: DateString;
  date_updated: DateString;
};

/**
 * Base fields for a first write: `date_created` and `date_updated` are the
 * same instant. The caller supplies the payload's schema `type_version` and the
 * write's idempotency key.
 */
export function datableFirstWrite(
  args: { type_version: number; idempotency_id: UUIDv4 },
  now: DateString,
): DatableEntityData {
  return {
    type_version: args.type_version,
    idempotency_id: args.idempotency_id,
    date_created: now,
    date_updated: now,
  };
}

/**
 * Base fields for a subsequent write: `date_created` carries forward from the
 * prior row so it records first-creation, while `date_updated` moves to `now`.
 * This mirrors how a versioned write preserves the original creation clock
 * across every later version.
 */
export function datableNextWrite(
  previous: Pick<DatableEntityData, 'date_created'>,
  args: { type_version: number; idempotency_id: UUIDv4 },
  now: DateString,
): DatableEntityData {
  return {
    type_version: args.type_version,
    idempotency_id: args.idempotency_id,
    date_created: previous.date_created,
    date_updated: now,
  };
}
