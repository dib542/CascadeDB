export type IsoDateTime = string;

export type UserId = string;

export type EntityId = string;

export function nowIso(date: Date = new Date()): IsoDateTime {
  return date.toISOString();
}
