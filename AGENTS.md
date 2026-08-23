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

- Thin store: `get` / `put` / `transactWrite` / pk-sk `query`. No product GSIs.
- Writer-owned cascading partition keys. The last segment is the writer `user_id` or a server-minted UUIDv7 the writer already owns. Security: a hostile writer can only self-DoS.
- Server-minted identity. First write discards any client `id` and mints a UUIDv7.
- Idempotency keys are UUIDv4.
- Versioned OCC: companion `VERSION-latest` plus canonical `VERSION-{padded}`; writes store `current + 1`.
- Sparse flags are `true` or `undefined`. Dynamo stores `N:1` or omits the attribute.
- `EntityType` is a generic parameter. Consumers own their unions.
- ClosetFriend domain stays in ClosetFriend. This repo has no Sortaria integration.
- NodeNext + subpath exports. No root barrels, no `export *`, no `import * as`, no barrel re-exports.
