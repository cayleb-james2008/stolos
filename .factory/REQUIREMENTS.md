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
  JSON content-type for mutations, stores state under `~/.local/share/fleet-ide/` with private
  data modes (0700 dirs, 0600 files), confines paths and refuses secret files including
  `.config/gh`. Evidence: `server/src/static-serving.ts:8-31`, `server/src/http-io.ts:34-56`,
  `server/src/util.ts:14-101,120-195`, `server/src/project-files.ts`.
  Done test: guard tests in `server/test/server.test.ts`; secret/symlink/GitHub CLI and
  private-data mode tests pass.
- **R4 Run workspace.** Add/open a folder, create a run, send prompts with optional images, stream
  messages/tools/plans/notices, steer/cancel/compact/rename, resume and reload. Evidence:
  `server/src/server.ts:75-297`, `web/src/ide/AppScreen.tsx`, e2e checks 1–38
  (`web/scripts/e2e.mjs`). Done test: full e2e suite passes 38/38 against fake fx.
- **R5 Review and undo.** Changes sheet lists changed files and diffs; snapshots restore previous
  bytes (≤2 MB), including deleting a created file; restore refuses secrets/folders/symlinks.
  Snapshots are taken from bytes read at approval/execution time (never previews) and exist only
  for allowed edits; denied, failed fs writes and no-op edits keep none; workspace writes are
  atomic via a same-directory temp file with mode preservation and same-inode check, and FIFO or
  non-regular files fail quickly instead of hanging. Evidence: `server/src/store-snapshots.ts`,
  `server/src/engine-writes.ts`, `server/src/util.ts`, `web/src/ide/RunChanges.tsx`, e2e
  changes/restore. Done test: e2e restore passes; restore guards, FIFO rejection, failed large
  write, atomic overwrite and execution-time/no-op/denied snapshot tests pass.
- **R6 Search and long runs.** This run and All runs search with bounded budgets and honest
  truncation; long replay loads newest 300 compacted events first, fetches older pages with Load
  earlier history, preserves early commands/latest metadata and keeps live events. Evidence:
  `server/src/run-search.ts`, `server/src/session-paging-http.ts`,
  `server/src/engine-events.ts:60-104`, `web/src/ide/useSessionOpen.ts`, tests
  `server/test/run-search.test.ts`, `server/test/session-paging.test.ts`. Done test: `npm test`
  passes (249/249 local with proved binaries after B34; `gate-order`, `permission-race`, `daemon-shutdown`, `store`, `run-search`, `session-paging`, `store-read-cache`, `event-stream`, `policy-events`, gate/policy fallback, launcher, file-race, private-data, event-log-health, lesson-helper, method and web-lib tests included)
  and the e2e All-runs assertion passes.
- **R7 Fleet Method and memory.** Each turn gets the 12-rule Fleet Method kernel and vault
  decisions/lessons. Evidence: `server/src/method.ts:38-82`. Done test: currently no direct unit
  test — gap tracked in backlog.
- **R8 Rattle policy slice.** Permission decisions use `fleet-policy` when present and valid,
  else the labelled TS mirror; parity and bounds are tested. Evidence:
  `core/rattle/policy/policy.rt`, `server/src/policy.ts`, `server/test/policy-core.test.ts`.
  Done test: 16-case parity table passes when the binary exists; fallback test passes.
- **R9 Honest UI state.** Missing/failed daemon shows reconnect banner and blocks composer;
  background approval/finish shows toast with Open run; drafts/images survive reopen/reconnect;
  a session log append failure shows a live warning notice and `/api/health` plus `/api/state`
  report `logs.incomplete` until the next successful append. Evidence: `web/src/ide/appEvents.ts`,
  `web/src/ide/AppScreen.tsx`, `server/src/engine-events.ts:62-93`, e2e checks, event-log-health
  test. Done test: e2e daemon kill/reconnect and toast checks pass; event-log-health passes.

## Non-functional requirements

- **N1 Checks:** `npm test`, `npm run typecheck`, `npm run build`, `npm run roles`, `npm run e2e`
  and isolated seeded render-check pass on the merged tree; CI green on every PR.
- **N2 Visual contract:** Kairos tokens only (no hardcoded hex), flat surfaces, ≥12 px text,
  ≥4.5:1 body contrast, reduced motion, first-fold questions at 1440x900 and 390x844 (ADR 0010,
  `web/JOB.md`, `web/scripts/render-check.mjs`). Done test: `npm run roles` and render-check pass.
- **N3 Honesty:** no `source: "rattle"` unless the binary ran; Rattle labelled a research preview;
  docs and README match code. Done test: review + parity/fallback tests + link check.
- **N4 Bounded inputs:** request bodies, search budgets, paging limits, image sizes, path
  lengths and lesson helper time/output are bounded. Evidence: `server/src/http-io.ts:34-56`,
  `run-search.ts:24-30`, `tools.ts:76-102`, `fleet.ts:69-170`. Done test: bounds unit tests and
  lesson-helper bounded timeout/output-cap tests pass; remaining daemon-memory gap tracked.
- **N5 Reliability:** atomic state and workspace file writes (same-directory temp, mode and
  same-inode check, rename, cleanup), non-blocking regular-file reads (FIFOs rejected), corrupt
  state quarantined, dropped event-log appends surfaced with warning/health/state flag and
  recovery notice, interrupted turns recovered with `connection_lost`/failed tools, idle
  eviction, detach safe. Evidence: `store.ts`, `store-events.ts`, `engine-events.ts`,
  `engine-writes.ts`, `util.ts`, `engine-recovery.ts`, `engine-lifecycle.ts`,
  `server/test/engine.test.ts`, `server/test/file-race.test.ts`,
  `server/test/event-log-health.test.ts`. Done test: engine, file-race and event-log-health tests
  pass.
