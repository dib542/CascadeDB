# CascadeDB

A DynamoDB-shaped entity store.

Product name: **Cascade**. It provides writer-owned cascading partition keys, server-minted identity, a thin store, and versioned optimistic concurrency, generic over a consumer's own entity types.

`@cascade/core` holds only the store contracts and helpers — no product domain types. Each consumer writes its own adapter over the same interface; the shapes and names are stable so an adapter maps onto them without translation.

## Principles

- **Thin store.** `EntityStore` is `get`, `put`, `transactWrite`, and primary-key `query`. `transactWrite` takes `{ puts, conditionChecks, updates }`. A backend is written as an `EntityStoreDriver` and wrapped by `createEntityStore`, which owns the sparse-flag boundary; an `EntityStore` is branded so it can only come from that factory, so a driver cannot skip the boundary. Product indexes, feeds, and HTTP SDKs do not live here.
- **Generic `EntityType`.** `@cascade/core` takes a string type parameter for the entity type. It defines no product union.
- **Writer-owned cascading partition keys.** Segments are `LABEL-value`, joined by `--` — for example `USER-{user_id}--BRIEF-{brief_id}`. A key is writer-owned when its root segment is the writer `user_id`, or its tail is a server-minted UUIDv7 the writer owns. This is a security convention: a hostile writer can only concentrate writes on partitions they own (self-DoS), never on another writer's keyspace. Flipping a key to root at another user with a non-minted tail breaks it.
- **Server-minted identity.** On a first write the server discards any client id and mints a UUIDv7. Idempotency keys are UUIDv4.
- **Append-only versions.** Data is never overwritten in place. A change mints a new canonical `VERSION-{padded}` snapshot and replaces the `VERSION-latest` companion pointer, expecting `current + 1`. The canonical Put is guarded by `attribute_not_exists(pk)`, so re-persisting an existing version is rejected rather than silently overwriting it. `versionedPutSpecs` builds the pair. See [Data is append-only](#data-is-append-only).
- **Sparse flags.** Any top-level `is_*` attribute is `true` or absent. `createEntityStore` encodes `true` to the DynamoDB number `1` on every write and decodes it back on every read; `false` is never stored.

## Data is append-only

The store keeps history. A row's payload is never edited in place — reading `put` / `transactWrite` as "upsert the current row" is the mistake the API is shaped to prevent.

- **A canonical `VERSION-N` snapshot is written once.** `versionedPutSpecs` guards it with `attribute_not_exists(pk)`, so a second write at the same version is rejected (`ConditionalPutFailedError`), never an overwrite.
- **`VERSION-latest` is a companion pointer, not the row of record.** Each write replaces it with a full copy of the newest snapshot. Replacing the pointer is not an in-place edit of any prior `VERSION-N`.
- **`put` is a low-level key upsert.** It replaces whatever is at a `pk`/`sk`. Reserve it for rows outside the versioned contract; route versioned data through `versionedPutSpecs` + `transactWrite`.

Patterns:

- **Append-only log / event rows.** Key each on a fresh server-minted UUIDv7 (e.g. `USER-{user_id}--EVENT-{event_id}`) and write it once. There is no `VERSION-latest`; a new fact is a new row, never a rewrite of an existing one.
- **A mutable entity.** It moves only by minting `VERSION-{n+1}` and replacing `VERSION-latest` in one `transactWrite` (via `versionedPutSpecs`). The `VERSION-1 … VERSION-N` snapshots remain exactly as written.
- **Delete.** Mint a new version carrying `is_deleted` (a tombstone snapshot); it becomes the new `VERSION-latest`. A consumer then treats the entity as gone and refuses further versions. Deletion is itself a new version, never an in-place payload edit.

The one in-place mutation is the aggregate-counter row (`AggregateEntityRow`), moved by atomic `ADD` through `transactWrite` `updates`. That moves counters, never an entity's payload or its version history.

## Package

`@cascade/core` is imported by subpath. There is no root barrel; the package `exports` map is `./*.js` → `./src/*.ts`, so every module is reached by its own path.

```ts
import { datableFirstWrite } from '@cascade/core/baseFields.js';
import { createInMemoryEntityStore } from '@cascade/core/inMemoryStore.js';
import { cascadingPartitionKey, labeledSegment } from '@cascade/core/partitionKey.js';
import { createEntityStore, versionedPutSpecs } from '@cascade/core/store.js';
import { uuidv7 } from '@cascade/core/uuid.js';
```

## Development

Node `>=24 <25`, npm `>=11 <12`.

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run test
```
