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

## Relations and indexes

The table answers two questions: one entity by identity, and its versions. The table partition key is the entity's instance identity; the table sort key is `VERSION-{n}` / `VERSION-latest`. Relations never go in the table sort key — they are served by secondary indexes. `@cascade/core` ships no indexes; it prescribes the shapes a consumer builds.

### List the children of a parent

To list the direct children of a parent — for example, list a user's items — build one relation index:

- **Composite hash** `(is_type_<parent>_child, <parent_id>, type, is_latest)`, **range** `date_updated`. One Query returns a parent's latest children of one type, newest first.
- **Direct children only.** The hash includes the sparse `is_type_<parent>_child` flag, which only a direct child carries, so the index stays sparse and deep descendants never appear in it.
- **`type` pins one child type.** `type` is a real top-level attribute and part of the hash, so one Query lists exactly one child type. Listing every child type is a fan-out — one Query per type.
- **Vanilla DynamoDB is one hash + one range.** If you express the composite hash through a tool that supports multi-attribute hashes, also give the plain-Dynamo stand-in: a single concatenated hash string `PARENT-{id}--TYPE-{child_type}--LATEST` with range `date_updated`. For "list my items" that is hash `USER-{user_id}--TYPE-ITEM--LATEST`, range `date_updated`.
- **Index changes are delete + create.** A GSI key schema or projection cannot be edited in place; changing either means dropping and recreating the index.

### Many-to-many is a join entity

A key-value store cannot index an array of ids, so a many-to-many relation is never an id list on a row. Model it as a **join entity** — one row per pair — which decomposes M:N into many-to-one plus one-to-many:

- Two foreign keys on the join, one to each side. **Each foreign key names a specific version of the versioned side it links**, never the bare entity id — see [Join rows link versions](#join-rows-link-versions).
- A parent-owned partition key (rooted at the owner, per the writer-owned rule), so a Query lists one side's edges.
- Optional reverse keys (`pk_reverse` / `sk_reverse`) to serve the other direction through a reverse-lookup index.

A join is a **descendant, not a direct child**: it does not carry `is_type_<parent>_child`, so it never crowds the child-list index above.

Lower cardinalities need no join:

- **1:N** is a named foreign key on the many-side row — e.g. `entity_id` on a fact row.
- **Optional 0:1** is a nullable foreign key, not a join.

### Join rows link versions

A join row links entity **versions**, never bare (unversioned) entities. Its key names the specific version of each versioned side it links, together with the join's **role** when it has one. Reading a fact that disputes an assertion, the join key fragment is `FACT-{fact_id}--VERSION-{n}--ASSERTION-{assertion_id}--VERSION-{m}--disputing`: the fact version, the assertion version, and the role. A link between other versions, or with a `supporting` role, is a different key — it cannot share a slot.

Because versions are append-only, a new version of either side gets its **own** join rows; it never edits or reuses the previous version's:

- Fact version N links assertion version M with a role (`supporting`, `disputing`). Those rows belong to fact vN.
- Publishing fact version N+1 writes fresh join rows under vN+1 — with whatever links vN+1 actually has — and leaves vN's joins untouched, as history.
- A reader of fact vN takes **only vN's joins**, normally the latest version's. It never unions links across versions.

Keying a join on bare, unversioned ids collapses this: a later version's link lands in an earlier version's slot (a `disputing` link overwrites a `supporting` one), and a reader that rebuilds relations from every link ever written mixes versions that were never true together. The version (and role) in the key is what keeps each version's relations its own. `@cascade/core` ships only the generic segment builders (`labeledSegment`, `cascadingPartitionKey`); the consumer's join key builder is where the side versions are required.

Example: an assertion–evidence relation is a join entity `ASSERTION_EVIDENCE` whose key names the assertion version and the evidence version it links (plus a role if the relation has one), partitioned under its owner, with optional `pk_reverse` / `sk_reverse` so both "evidence for this assertion version" and "assertions citing this evidence version" each resolve to a single Query.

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
