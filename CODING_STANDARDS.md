# Coding standards

## Everywhere

- Each source file stays at about 300 lines or less and does one job. Generated files, data and
  lockfiles are exempt.
- Prefer a few deep modules with small interfaces to many thin wrappers.
- Comment only where the reason is not obvious.
- Delete code that nothing uses.

## Server

- Node 26 runs the TypeScript directly, so only erasable syntax: no enums, namespaces or
  parameter properties. Use `import type` and write `.ts` on relative imports.
- No runtime dependencies. Strict types; no `any` where a type is easy to write.
- Never guess what a shell command will do in order to decide whether it is safe. The box limits
  what it can touch. `server/src/check-words.ts` only picks what to run again.
- A result rests on facts: snapshots, exit codes, the check that saw the final files. Anything
  unknown ends as not checked.
- Every path from a client goes through `resolveWithin` or `expandHome`.
- Requests: the `Host` must be loopback. An `Origin` header is allowed only when it matches
  loopback; a missing `Origin` is accepted. Mutations need `content-type: application/json`, and
  reject an `Origin` header when present if it is not loopback/allowed. Never widen the bind.
- Secret-looking names come from one list, `server/src/secret-files.ts`.
- Keys stay in the daemon. Never put one in the box, a log, an event or an error message.
- The box, the snapshots and undo must fail closed: hide, keep or say so when unsure.
- A restart closes whatever was open and says it was stopped, unless a killed turn goes on once
  by itself in the same turn (never after Stop, in practice, or more than 12 hours later).

## Screen

- State comes from the reducer in `web/src/lib/`; components only draw it. Unknown event types are
  ignored, and old logs still open.
- Colours come from `web/src/tokens.css`. The rest is in [docs/DESIGN.md](docs/DESIGN.md).

## Tests

- `node:test`, against the real thing: real git, real bubblewrap, real files. The model is the one
  stand-in. A test that needs a missing program skips and prints why.
- Temporary folders go under the system temp directory and are removed after the test.
- No test calls a model or touches a running daemon or real user data.
- See a new check fail before making it pass. Never weaken a test or a contrast rule to get green.

## Rattle

- `core/rattle/src/main.rt` and the mirror in `server/src/verdict.ts` change together, and
  `server/test/core.test.ts` covers the new row.
- A result is labelled `rattle` only when the binary ran. Never commit a binary.
- How to build and prove: [docs/rattle.md](docs/rattle.md).
