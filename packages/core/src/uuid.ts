import { v4, v7 } from 'uuid';
import type { UUIDv4, UUIDv7 } from './primitives.js';

/**
 * Server-minted entity identity: a time-sortable UUIDv7. Identity is always
 * server-minted, so this is the only place a new entity id comes from.
 */
export function uuidv7(): UUIDv7 {
  return v7() as UUIDv7;
}

/** Idempotency keys are UUIDv4 — a random replay token, not a sortable id. */
export function uuidv4(): UUIDv4 {
  return v4() as UUIDv4;
}

const UUIDV7_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUIDV4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuidv7(value: unknown): value is UUIDv7 {
  return typeof value === 'string' && UUIDV7_REGEX.test(value);
}

export function isUuidv4(value: unknown): value is UUIDv4 {
  return typeof value === 'string' && UUIDV4_REGEX.test(value);
}

/**
 * First-write identity. The client cannot choose an entity's id: whatever it
 * sent is discarded and the server mints a fresh UUIDv7. Keeping the discarded
 * argument in the signature documents the contract at every call site — the
 * caller passes the client value and gets a server value back.
 */
export function mintFirstWriteId(_clientId?: string): UUIDv7 {
  return uuidv7();
}
