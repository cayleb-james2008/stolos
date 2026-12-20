# Requirements

Evidence uses repo paths at main `76e5e16` (v0.3.0). Each requirement has a done test.

## Product requirements

- **R1 Approval before action.** File-write and shell permission requests from the engine show a
  permission card with path, command/working folder and diff; nothing is written or executed until
  an offered option is chosen. Stolos enforces client `fs/write_text_file` approval itself;
  shell approval depends on fx sending `session/request_permission` (see D-12). Evidence:
  `server/src/engine-request.ts:39-221,133-137`,
  `server/src/engine-permissions.ts:28-76`, `web/src/ide/PermissionCard.tsx`, e2e approval checks
  (`web/scripts/e2e.mjs:202-228`). Done test: e2e keyboard + click approvals pass; a cancelled or
  unknown option never allows (`server/test/policy-core.test.ts`).
- **R2 Honest turn proof.** Every turn writes a receipt and classifies it as `VERIFIED`,
  `NEEDS_CHECK`, `FAILED` or `NO_CHANGES`; `VERIFIED` needs a passing check after the last edit.
  Evidence: `server/src/gate.ts:7-91`, `core/rattle/src/main.rt`, `server/test/gate.test.ts`,
  `server/test/gate-core.test.ts`. Done test: 7-case parity table passes; a check before the last
  edit is not `VERIFIED`.
- **R3 Local-only state and guards.** Daemon binds `127.0.0.1`, requires loopback Host/Origin and
  JSON content-type for mutations, stores state under `~/.local/share/fleet-ide/`, confines paths
  and refuses secret files. Evidence: `server/src/static-serving.ts:8-31`,
  `server/src/http-io.ts:34-56`, `server/src/util.ts:14-101`, `server/src/project-files.ts`.
  Done test: guard tests in `server/test/server.test.ts`; secret/symlink tests pass.
- **R4 Run workspace.** Add/open a folder, create a run, send prompts with optional images, stream
  messages/tools/plans/notices, steer/cancel/compact/rename, resume and reload. Evidence:
  `server/src/server.ts:75-297`, `web/src/ide/AppScreen.tsx`, e2e checks 1–38
  (`web/scripts/e2e.mjs`). Done test: full e2e suite passes 38/38 against fake fx.
- **R5 Review and undo.** Changes sheet lists changed files and diffs; snapshots restore previous
  bytes (≤2 MB), including deleting a created file; restore refuses secrets/folders/symlinks.
  Evidence: `server/src/store-snapshots.ts`, `server/src/engine-writes.ts:130-164`,
  `web/src/ide/RunChanges.tsx`, e2e changes/restore. Done test: e2e restore passes; restore guards
  unit-tested.
- **R6 Search and long runs.** This run and All runs search with bounded budgets and honest
  truncation; long replay loads newest 300 compacted events first, fetches older pages with Load
  earlier history, preserves early commands/latest metadata and keeps live events. Evidence:
  `server/src/run-search.ts`, `server/src/session-paging-http.ts`,
  `server/src/engine-events.ts:60-104`, `web/src/ide/useSessionOpen.ts`, tests
  `server/test/run-search.test.ts`, `server/test/session-paging.test.ts`. Done test: `npm test`
  passes (227/227 local with proved binaries after B28; `gate-order`, `permission-race`, `daemon-shutdown`, `store`, `run-search`, `session-paging`, `store-read-cache`, `event-stream`, `policy-events`, gate/policy fallback, launcher, file-race, method and web-lib tests included)
  and the e2e All-runs assertion passes.
- **R7 Fleet Method and memory.** Each turn gets the 12-rule Fleet Method kernel and vault
  decisions/lessons. Evidence: `server/src/method.ts:38-82`. Done test: currently no direct unit
  test — gap tracked in backlog.
- **R8 Rattle policy slice.** Permission decisions use `fleet-policy` when present and valid,
  else the labelled TS mirror; parity and bounds are tested. Evidence:
  `core/rattle/policy/policy.rt`, `server/src/policy.ts`, `server/test/policy-core.test.ts`.
  Done test: 16-case parity table passes when the binary exists; fallback test passes.
- **R9 Honest UI state.** Missing/failed daemon shows reconnect banner and blocks composer;
  background approval/finish shows toast with Open run; drafts/images survive reopen/reconnect.
  Evidence: `web/src/ide/appEvents.ts`, `web/src/ide/AppScreen.tsx`, e2e checks. Done test: e2e
  daemon kill/reconnect and toast checks pass.

## Non-functional requirements

- **N1 Checks:** `npm test`, `npm run typecheck`, `npm run build`, `npm run roles`, `npm run e2e`
  and isolated seeded render-check pass on the merged tree; CI green on every PR.
- **N2 Visual contract:** Kairos tokens only (no hardcoded hex), flat surfaces, ≥12 px text,
  ≥4.5:1 body contrast, reduced motion, first-fold questions at 1440x900 and 390x844 (ADR 0010,
  `web/JOB.md`, `web/scripts/render-check.mjs`). Done test: `npm run roles` and render-check pass.
- **N3 Honesty:** no `source: "rattle"` unless the binary ran; Rattle labelled a research preview;
  docs and README match code. Done test: review + parity/fallback tests + link check.
- **N4 Bounded inputs:** request bodies, search budgets, paging limits, image sizes and path
  lengths are bounded. Evidence: `server/src/http-io.ts:34-56`, `run-search.ts:24-30`,
  `tools.ts:76-102`. Done test: bounds unit tests pass; remaining daemon-memory gap tracked.
- **N5 Reliability:** atomic state writes, corrupt state quarantined, interrupted turns recovered
  with `connection_lost`/failed tools, idle eviction, detach safe. Evidence: `store.ts:26-73`,
  `engine-recovery.ts`, `engine-lifecycle.ts`, `server/test/engine.test.ts`. Done test: engine
  tests pass.
