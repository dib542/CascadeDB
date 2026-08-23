import { randomUUID } from 'node:crypto';
import { v7 as uuidv7 } from 'uuid';

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Server-minted entity identity. Time-sortable UUIDv7. */
export function mintEntityId(): string {
  return uuidv7();
}

/** Idempotency keys are UUIDv4 (client- or server-generated). */
export function mintIdempotencyKey(): string {
  return randomUUID();
}

export function isUuidV7(value: string): boolean {
  return UUID_V7.test(value);
}

export function isUuidV4(value: string): boolean {
  return UUID_V4.test(value);
}

/**
 * First-write identity. Any client-supplied id is discarded; the server mints
 * a UUIDv7. Updates keep the id already stored on the entity.
 */
export function mintCreateId(_clientId?: string): string {
  return mintEntityId();
}

export function assertIdempotencyKey(value: string): void {
  if (!isUuidV4(value)) {
    throw new Error('idempotency_key must be UUIDv4');
  }
}
