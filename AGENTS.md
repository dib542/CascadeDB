# Agent notes

Product data lives in AWS first. A consumer's local `.data` is a cache of that. GitHub holds code, not catalogues, JSON dumps, or GLBs. Apps fetch from that store when they run. They do not commit the dump. Scripts are TypeScript. If you do not know which of those a new thing belongs in, ask before anyone builds it.

## Gates

Run from the repo root. CI runs the same sequence.

| Gate   | Command                |
| ------ | ---------------------- |
| Format | `npm run format:check` |
| Lint   | `npm run lint`         |
| Types  | `npm run typecheck`    |
| Tests  | `npm run test`         |

Fix with `npm run format` and `npm run lint:fix`. Node `>=24 <25`, npm `>=11 <12`.

## Enforcement

Each review rule below has a check that runs in the gates above (and so in the CI "Format, lint, typecheck, test" job). The checks live in `scripts/`; the deny-word lists live in one source file, `scripts/lint/denyWords.mjs`.

| Rule | Enforced by |
| --- | --- |
| No product-domain names; describe the store on its own terms | `npm run lint` → product-domain check over tracked files and, in CI, the PR title and body |
| No person or bot names; say "the reviewer" or "the owner" | `npm run lint` → names check over files, the PR title/body, and the PR's own commit range; plus a commit-msg hook |
| Version sort keys are 8-digit padded (`padVersion`) | `npm run lint` → unpadded-version check over whole `.md` and `.ts` files, and, in CI, the PR title and body |
| The in-memory driver honours the transaction and sparse-flag contract | `npm run test` → the `runDriverContract` suite |
| No unconditioned versioned write through raw `put` | `npm run typecheck` → `put` rejects a version-key sk and points at `versionedPutSpecs`; plus a `createEntityStore` runtime guard (`npm run test`) that rejects a raw version-key write in `put` / `transactWrite` |
| Join keys name each side's padded version; the role lives in data | `npm run typecheck` → `JoinSortKey` / `JoinPartitionKey` |
| Relative imports name the file on disk — no `.js` specifier that resolves to a `.ts` sibling (Node 24 strips types; it does not rewrite extensions) | `npm run lint` → `scripts/check-ts-imports.ts` over tracked source, tests, and scripts |

## Commits

Conventional commits only: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`.

## Pull requests

Squash-merge only. The PR title (≤70 characters) becomes the squash subject — keep it in conventional-commit form. The body should read as one cohesive change from `main`.

## Cascade principles

`@cascade/core` holds only the store contracts and helpers — the row and payload shapes, the partition-key rules, versioning, and the sparse-flag boundary — generic over a consumer's own entity types. It defines no product domain. The shapes and names are fixed, so a consumer adapter maps onto them without translation.

- Thin store: `get` / `put` / `transactWrite` / pk-sk `query`. `transactWrite` takes `{ puts, conditionChecks, updates }` and rejects two actions on one item, as DynamoDB does. A backend is an `EntityStoreDriver` wrapped by `createEntityStore`; the returned `EntityStore` is branded so it can only come from that factory. No product GSIs — a consumer that needs an index adds it in its own layer.
- Writer-owned cascading partition keys. Segments are `LABEL-value`, joined by `--` (e.g. `USER-{user_id}--BRIEF-{brief_id}`). A key is writer-owned when its root segment is the writer `user_id`, or its tail is a server-minted UUIDv7 the writer owns. A hostile writer can only self-DoS; never flip a key to root at another user with a non-minted tail.
- Server-minted identity. A first write discards any client id and mints a UUIDv7. Idempotency keys are UUIDv4.
- Append-only versions. Data is never overwritten in place. A change mints the next canonical `VERSION-{padded}` — the number zero-padded to eight digits by `padVersion` (`VERSION_SK_PAD_WIDTH`), e.g. `VERSION-00000002`, so keys sort in version order — and replaces the `VERSION-latest` companion pointer with a full copy of that snapshot; a write stores `current + 1`, guarded by `attribute_not_exists(pk)` on the canonical row, so re-persisting an existing version is rejected, not an overwrite. Prior `VERSION-{padded}` snapshots stay as written, for history. Replacing `VERSION-latest` is a pointer move, not an edit of any `VERSION-{padded}`. The latest companion put is conditioned on the companion the writer read (absent, or unchanged since the read), so `VERSION-latest` only advances and never moves backwards — a stale writer is rejected.
- Never treat the API as upsert. `put` is a raw key upsert; do not use it — or a hand-built `transactWrite` — to overwrite a `VERSION-{padded}` payload. Route versioned data through `versionedPutSpecs`. A delete is a NEW version carrying `is_deleted`; a consumer then treats the entity as gone and refuses further versions. The only in-place mutation is an `AggregateEntityRow` counter (atomic `ADD` via `updates`), which moves counters, never payload or history.
- Sparse flags: any top-level `is_*` attribute is `true` or absent. `createEntityStore` is the single boundary — it encodes `true` → `N:1` on write and decodes back on read; drivers stay sparse-flag-agnostic and nothing stores `false`. `buildUpdateExpression` is a pure translator and does not encode.
- Row and payload field names are fixed: `pk`, `sk`, `type`, `type_version`, `idempotency_id`, `date_created`, `date_updated`, `is_deleted`, `is_latest`, `is_type_<type>`, `data`.
- Relations live in indexes, not the table sort key. Table PK is instance identity; table SK is `VERSION-{padded}` / `VERSION-latest`. This repo ships no indexes; it prescribes their shape. List-children index: composite hash `(is_type_<parent>_child, <parent_id>, type, is_latest)`, range `date_updated`, direct children only (the sparse `is_type_<parent>_child` flag). `type` is part of the hash, so a Query pins one child type and listing all types is a fan-out. Plain-Dynamo stand-in for the composite hash: `PARENT-{id}--TYPE-{child_type}--LATEST` + `date_updated`. GSI key/projection changes are delete + create.
- Many-to-many is a join entity, never an id array: two foreign keys, a parent-owned PK, optional reverse `pk_reverse` / `sk_reverse`. A join links entity VERSIONS, not bare ids: exactly one join row per versioned pair, its key naming each side's padded version, with the nature of the join in `data` and never as a key suffix. A new version of either side gets its own join rows, and a reader takes only the joins of the version it reads. Joins are descendants (no `is_type_<parent>_child`), so they stay out of the child-list index. 1:N is a named FK on the many-side row (e.g. `entity_id` on a fact); optional 0:1 is a nullable FK, not a join.
- `EntityType` is a generic string parameter. Consumers own their unions; this repo defines none.
- Product domain stays in the consumer. This repo defines no product entities or integrations.
- NodeNext + subpath exports (`./*.js` → `./src/*.ts`). No root barrels, no `export *`, no `import * as`, no barrel re-exports.

## Consumers

<!-- cascade-allow-start: product-domain — names the one example consumer that persists through this store -->

Sortaria is a product that persists through this store. Its adapter and its entity types live in Sortaria, not here: `@cascade/core` stays generic, and Sortaria owns its own types and maps them onto the store contracts above. Sortaria's local `.data` is a cache of the AWS store described at the top of this file, not a second source of truth.

<!-- cascade-allow-end: product-domain -->
