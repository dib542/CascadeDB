# CascadeDB

A DynamoDB-based storage layer.

Product name: **Cascade**. This repo is the generalized extract of the ClosetFriend entity/sync store: writer-owned cascading partition keys, server-minted identity, thin store, versioned OCC.

ClosetFriend domain types stay in ClosetFriend. Consumers (ClosetFriend, later Sortaria) write their own adapters.

## Principles

- **Thin store.** `EntityStore` is `get`, `put`, `transactWrite`, and primary-key `query`. Product GSIs, feeds, mesh, and HTTP SDKs do not live here.
- **Generic `EntityType`.** `@cascade/core` takes a string type parameter. It does not define a product union.
- **Writer-owned cascading partition keys.** The last `#` segment is the writer `user_id` or a server-minted UUIDv7 that writer already owns. This is a security convention: a hostile writer can only concentrate writes on their own partitions (self-DoS), never another writer's keyspace.
- **Server-minted identity.** On first write the server discards any client `id` and mints a UUIDv7. Idempotency keys are UUIDv4.
- **Versioned OCC.** Each write stores canonical `VERSION-{padded}` and a `VERSION-latest` companion. Optimistic concurrency expects the current version and writes `current + 1`.
- **Sparse flags.** `true` or absent (`undefined`). Dynamo representation is Number `1` or the attribute is omitted.

## Package

`@cascade/core` is imported by subpath. There is no root barrel.

```ts
import { mintCreateEntity } from '@cascade/core/baseFields';
import { InMemoryEntityStore } from '@cascade/core/inMemoryStore';
import { userOwnedPartitionKey } from '@cascade/core/partitionKey';
import { versionedWriteItems } from '@cascade/core/store';
```

## Development

```bash
npm ci
npm run format:check
npm run lint
npm run typecheck
npm run test
```
