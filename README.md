# CascadeDB

A DynamoDB-shaped entity store.

Product name: **Cascade**. This repo is the generalized extract of the ClosetFriend entity/sync store: writer-owned cascading partition keys, server-minted identity, a thin store, and versioned optimistic concurrency.

`@cascade/core` keeps the shapes and names of the ClosetFriend `entitySync` layer, so a consumer adapter maps onto it without translation. ClosetFriend domain types stay in ClosetFriend. Consumers (ClosetFriend, and later Sortaria) write their own adapters.

## Principles

- **Thin store.** `EntityStore` is `get`, `put`, `transactWrite`, and primary-key `query`. `transactWrite` takes `{ puts, conditionChecks, updates }`. A backend is written as an `EntityStoreDriver` and wrapped by `createEntityStore`, which owns the sparse-flag boundary; an `EntityStore` is branded so it can only come from that factory, so a driver cannot skip the boundary. Product indexes, feeds, and HTTP SDKs do not live here.
- **Generic `EntityType`.** `@cascade/core` takes a string type parameter for the entity type. It defines no product union.
- **Writer-owned cascading partition keys.** Segments are `LABEL-value`, joined by `--` — for example `USER-{user_id}--BRIEF-{brief_id}`. A key is writer-owned when its root segment is the writer `user_id`, or its tail is a server-minted UUIDv7 the writer owns. This is a security convention: a hostile writer can only concentrate writes on partitions they own (self-DoS), never on another writer's keyspace. Flipping a key to root at another user with a non-minted tail breaks it.
- **Server-minted identity.** On a first write the server discards any client id and mints a UUIDv7. Idempotency keys are UUIDv4.
- **Versioned OCC.** Each write stores a canonical `VERSION-{padded}` snapshot and a `VERSION-latest` companion, and expects `current + 1`. The canonical Put is guarded by `attribute_not_exists(pk)`, so a second writer racing the same version is rejected.
- **Sparse flags.** Any top-level `is_*` attribute is `true` or absent. `createEntityStore` encodes `true` to the DynamoDB number `1` on every write and decodes it back on every read; `false` is never stored.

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
