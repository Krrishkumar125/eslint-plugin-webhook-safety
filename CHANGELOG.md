# Changelog

## 0.4.0 (2026-12-24)

- `require-raw-body`: detect NestJS `@Body()` parameters passed directly to `constructEvent` (#2, #3).
- `require-raw-body`: detect Fastify default JSON parsing and JSON-parsing `addContentTypeParser('application/json', ...)` when `req.body` is passed to `constructEvent`, while allowing `@fastify/raw-body` (`req.rawBody`) and raw `parseAs: 'buffer' | 'string'` content-type parsers (#1).
- Docs: update redirecting Stripe webhook docs link in `docs/rules/require-raw-body.md`.

## 0.3.0 (2026-11-29)

- New rule `timing-safe-signature-compare` (recommended: error): an HMAC digest compared with `===`, `!==`, `==` or `!=`.
  `--fix` rewrites it to a length check plus `crypto.timingSafeEqual` and adds the import. The fixed code returns the same
  result as before for every input, including a missing or repeated header, and a test runs it to prove that. A `digest()`
  with no encoding returns a Buffer, so that comparison is reported without a fix.
- `meta.version` now matches the package version (0.2.1 and 0.2.2 reported 0.2.0).

## 0.2.2 (2026-10-25)

- README: npm weekly downloads badge (docs only, no code changes).

## 0.2.1 (2026-10-23)

- npm metadata: shorter description, focused keywords, homepage/bugs links; README links sibling packages.

## 0.2.0 (2026-10-22)

- `require-idempotency` is now conservative: it reports only **direct** writes in the handler (DB, queue, email,
  payment calls) with no `event.id` use, and points at that write. Helper calls that receive event-derived data
  are treated as possibly idempotent (false positive found on twentyhq/twenty). New `strict` option restores
  the broader check. The message now reads as a suggestion and links the docs.
- `require-signature-verification` no longer reports handlers that pass the request to a helper (verification in another file).
- `require-raw-body` ignores `express.json({ verify })` and handlers that verify something other than `req.body` (e.g. `req.rawBody`).
- README: correct example output and a TypeScript setup section.
- Release smoke test now covers ESLint 8.57 (flat and legacy), 9, 10 and `@typescript-eslint/parser`. CI adds Windows.

## 0.1.0 (2026-10-22)

- Rules: `require-raw-body`, `require-signature-verification`, `require-idempotency`, `bullmq-require-job-id`.
- Configs: `recommended`, `strict`, `legacy-recommended`, `legacy-strict`.
- Tested on 8 open-source apps (Stripe/BullMQ users). False positives fixed before release:
  - `require-signature-verification` ignores authenticated endpoints (e.g. CRUD APIs that manage webhook subscriptions).
  - `require-idempotency` ignores verify-and-return wrappers that return the event to the caller.
