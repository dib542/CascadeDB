# Agent notes

## Gates

Run from the repo root. CI runs the same sequence.

| Gate   | Command                |
| ------ | ---------------------- |
| Format | `npm run format:check` |
| Lint   | `npm run lint`         |
| Types  | `npm run typecheck`    |
| Tests  | `npm run test`         |

Fix with `npm run format` and `npm run lint:fix`. Node `>=24 <25`, npm `>=11 <12`.

## Commits

Conventional commits only: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`.

## Pull requests

David squash-merges only. The PR title (≤70 characters) becomes the squash subject — keep it in conventional-commit form. The body should read as one cohesive change from `main`.

## Cascade principles

`@cascade/core` holds only the store contracts and helpers — the row and payload shapes, the partition-key rules, versioning, and the sparse-flag boundary — generic over a consumer's own entity types. It defines no product domain. The shapes and names are fixed, so a consumer adapter maps onto them without translation.

- Thin store: `get` / `put` / `transactWrite` / pk-sk `query`. `transactWrite` takes `{ puts, conditionChecks, updates }` and rejects two actions on one item, as DynamoDB does. A backend is an `EntityStoreDriver` wrapped by `createEntityStore`; the returned `EntityStore` is branded so it can only come from that factory. No product GSIs — a consumer that needs an index adds it in its own layer.
- Writer-owned cascading partition keys. Segments are `LABEL-value`, joined by `--` (e.g. `USER-{user_id}--BRIEF-{brief_id}`). A key is writer-owned when its root segment is the writer `user_id`, or its tail is a server-minted UUIDv7 the writer owns. A hostile writer can only self-DoS; never flip a key to root at another user with a non-minted tail.
- Server-minted identity. A first write discards any client id and mints a UUIDv7. Idempotency keys are UUIDv4.
- Versioned OCC: canonical `VERSION-{padded}` snapshot plus a `VERSION-latest` companion; a write stores `current + 1`, guarded by `attribute_not_exists(pk)` on the canonical row.
- Sparse flags: any top-level `is_*` attribute is `true` or absent. `createEntityStore` is the single boundary — it encodes `true` → `N:1` on write and decodes back on read; drivers stay sparse-flag-agnostic and nothing stores `false`. `buildUpdateExpression` is a pure translator and does not encode.
- Row and payload field names are fixed: `pk`, `sk`, `type`, `type_version`, `idempotency_id`, `date_created`, `date_updated`, `is_deleted`, `is_latest`, `is_type_<type>`, `data`.
- `EntityType` is a generic string parameter. Consumers own their unions; this repo defines none.
- Product domain stays in the consumer. This repo defines no product entities or integrations.
- NodeNext + subpath exports (`./*.js` → `./src/*.ts`). No root barrels, no `export *`, no `import * as`, no barrel re-exports.
