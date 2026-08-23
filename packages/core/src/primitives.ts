/**
 * Type-level primitives shared across the store. These are the branded string
 * shapes ClosetFriend's `entitySync` layer keys on, lifted here verbatim so a
 * consumer adapter can reuse them without redeclaring the format.
 *
 * The template-literal brands are structural, not nominal: any string that
 * matches the shape is assignable, so `uuidv7()` / `uuidv4()` (in `uuid.ts`)
 * return them without a cast at the call site while the runtime regex stays
 * the single source of truth for the format.
 */
export type UUIDv4 = `${string}-${string}-4${string}-${string}-${string}`;
export type UUIDv7 = `${string}-${string}-7${string}-${string}-${string}`;

// ISO-8601 with millisecond precision and a `Z` UTC marker. This is the wire
// shape for the client-stamped `date_created` / `date_updated` a payload
// carries, distinct from any server clock a consumer stamps on the row.
export type DateString = `${number}-${number}-${number}T${number}:${number}:${number}.${number}Z`;

export type JsonPrimitive = string | number | boolean | null;
export type JsonObject = { [key: string]: JsonValue };
export type JsonArray = Array<JsonValue>;
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;

/**
 * `new Date(...).toISOString()` narrowed to `DateString`. `toISOString()`
 * always emits millisecond precision with a `Z`, so the brand holds by
 * construction — the cast records that fact rather than trusting the caller.
 */
export function nowDateString(date: Date = new Date()): DateString {
  return date.toISOString() as DateString;
}
