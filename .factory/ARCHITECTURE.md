# Architecture

Source of truth for decisions: `docs/adr/`; Rattle boundary: `docs/rattle-backend-plan.md`,
ADR 0009, `core/rattle/README.md`. Line counts at main `76e5e16` unless noted; server route split, shared tool-input and search-snippet modules re-measured 2026-12-20 after B21 slices 1-3, engine context types after B21 slice 5, web layering after B21 slice 6 and ProofDetail Option 2, web App props after B21 slice 7, store/test counts after B25, shutdown/test counts after B26, and permission-race/test counts
after B27, gate-order/test counts after B28, proof-honesty/test counts after B29,
file-I/O/snapshot/test counts after B30, phone-composer/e2e counts after B31, modal-focus counts
after B32, secret/data-mode/test counts after B33, and event-log/lesson-helper/test counts after
B34.

## Module map

| Area | Paths | Notes |
| --- | --- | --- |
| Entry/launcher | `server/src/main.ts` (45), `bin/fleet-ide` (190), `shell/fleet_ide_window.py` (128) | Daemon start, async shutdown that awaits fx child exit/SIGKILL cleanup, systemd/nohup launcher with pid-tracked stop and mode status, GTK/WebKit window |
| HTTP/SSE | `server/src/server.ts` (271), `routes/projects.ts` (80), `http-io.ts`, `static-serving.ts`, `event-stream.ts`, `session-paging-http.ts` | Loopback guards, JSON API, static `web/dist`, SSE, paging helpers; `/api/health` and `/api/state` include `logs` append status after B34; project file/list/search read routes moved to `routes/projects.ts`; remaining API routes inline |
| Engine/ACP | `server/src/acp.ts` (210), `engine.ts` (272) + 17 `engine-*.ts` (2,446 lines; 2,718 total) | fx ACP child over stdio; `AcpConn.close()` awaits child exit with referenced 1500 ms SIGKILL grace; `probeFxVersion()` escalates to SIGKILL; turns, permissions, writes, recovery, notifications, requests, context relay; per-Engine/session gate queue keeps gate events in turn finish order; `engine-events.ts` (133) broadcasts live events and emits/records log failure and recovery notices after B34; steer timeout cleanup, validated permission options, fd/O_NOFOLLOW writes; same-directory atomic temp write with mode/inode checks and execution-time snapshots (`engine-writes.ts` 293); all context shapes defined once in `engine-types.ts` (209) |
| Store | `store.ts` (282), `store-events.ts` (476), `store-snapshots.ts` (100), `store-schema.ts` | JSON state (unreadable state refuses load; failed saves stay dirty and retry with capped backoff), event logs + compaction, snapshots incl. `deleteSnapshot`, atomic writes; append failures tracked in `logStatus()` with `incomplete`/`droppedEvents`/`error` after B34; data dirs 0700 and state/log/compaction/snapshot files 0600 after B33 |
| Proof/policy | `kernel-spawn.ts` (new async runner), `gate.ts`, `policy.ts`, `tools.ts`, `shell*.ts` (1,054 across 6 files) | TS mirrors + async Rattle binary bridges (5 s/8 s timeout, private temp files, honest fallback); permission option validation; escaped receipt fields; sanitized ACP kind/name; shell classification still pure TS |
| Search/files | `search.ts` (116), `run-search.ts` (292), `project-files.ts` (104), `diff.ts` (207), `util.ts` (256), `shared/tool-input.ts` (19), `shared/search-text.ts` (13) | Workspace file APIs, bounded scans, run search, diffs, path/secret guards (incl. `.config/gh` after B33), private data-mode helpers, non-blocking `O_NONBLOCK`/`O_NOFOLLOW`/fd helpers reject FIFOs before reading; shared tool-input string key lookup/array join and shared search whitespace flatten/snippet window |
| Fleet/memory | `method.ts` (80), `fleet.ts` (172) | Fleet Method prompt, skills discovery, bounded lessons helper (15 s timeout, SIGTERM/SIGKILL 100 ms grace, 1 MB output cap) after B34 |
| Rattle | `core/rattle/src/main.rt` (178), `core/rattle/policy/policy.rt` (236) | Proved gate and permission kernel; built by `scripts/build-rattle-core-proved.sh` |
| Web app | `web/src/App.tsx` (300), `ide/AppScreen.tsx` (269), `ide/*`, `components/fleet/*`, `components/Marks.tsx` (76), `components/ui/*`, `lib/*`, `chrome/FocusSheet.tsx` | React 19 + Vite + Tailwind 4; `@assistant-ui/react` transcript; hook-based state in App; `AppScreenProps` has 51 fields after B21 slice 7 (`appTheme: AppTheme`); shared Fleet marks (`CrownMark`, `VerdictStamp`) live in `components/Marks.tsx` |
| Tokens/styles | `web/src/tokens.css` (540), `web/src/motion.ts` | Single source for colour and motion (Kairos) |
| Checks | `web/scripts/e2e.mjs` (1175), `render-check.mjs` (977), `product-rules.mjs` (542), `role-coverage.mjs` (263) | Browser e2e (incl. B31 390/360 phone composer overlap and 44 px hit-target measurements, B32 modal focus/scroll checks), render/spacing/contrast rules, role/dead-file gate |
| Tests | `server/test/*.test.ts` (34 files, 249 tests), `server/test/fixtures/fake-fx.mjs` | node:test; fake fx drives engine and browser suites; `daemon-shutdown.test.ts` covers stubborn child cleanup and prompt normal stop; `permission-race.test.ts` covers slow-policy close/cancel/exit/reconnect settlement; `gate-order.test.ts` covers slow-gate turn/proof ordering; B29 tests cover receipt escaping, pipeline/`||` writes, inline/arbitrary script checks and a malicious-kind fake-fx run; B30 tests cover FIFO rejection, failed large write, atomic overwrite, and execution-time/no-op/denied snapshots; B33 tests cover `.config/gh` secret refusals and 0700/0600 data modes; B34 tests cover dropped event-log warning/health/recovery and bounded stubborn/noisy lesson helper; `bridge-async.test.ts` covers slow-kernel non-blocking + timeout fallback; `web-lib.test.ts` pins server/web tool-input parser and search snippet behavior |

## Data flow

1. Browser (`web/dist`) calls loopback JSON API and `/api/events` SSE; no direct binary calls.
2. `server.ts` guards Host/Origin/content-type, calls `routes/projects.ts` for project file/list/search reads, and routes the rest to engine/store/file helpers.
3. Engine opens or resumes `fx acp --permission-mode <mode>` over stdio (`acp.ts`); streams ACP
   updates as Fleet events with monotonic `seq`; writes events to `store-events` atomically.
4. Permission requests wait in `engine-permissions` (visible until the one `settlePermission`
   guard claims them); `fleet-policy` (or TS mirror) decides allow/always; only the captured
   current live connection for the active turn is answered or written; fs writes are confined and
   secret-blocked in `engine-writes`/`engine-request`.
5. Turn end writes a receipt (`gate.ts`), classifies via `fleet-gate` or TS mirror, and emits
   `gate` with `source` + hash; classification/emission serialize per session in turn finish
   order, so a slow gate cannot overtake a later turn's proof; UI shows proof cards/sheets and
   replay reconstructs from events (`web/src/lib/reduce.ts`).

## Rattle boundary (today)

- **In Rattle (proved locally):** receipt verdict (`core/rattle/src/main.rt`), permission option
  decision (`core/rattle/policy/policy.rt`, canonical tab/line protocol).
- **Adapters in TS:** binary path resolution, temp files, async spawn/timeout, hashing, fallback
  labels (`gate.ts`, `policy.ts`, `kernel-spawn.ts`), runtime wiring (`engine-permissions.ts`,
  `engine-turn.ts`).
- **Still TS though pure and planned for Rattle:** secret-path lexical rules (`util.ts:120-195`),
  tool mutation/execute/check classification (`tools.ts:50-72`), image bounds (`tools.ts:76-104`),
  shell classifier (1,054 lines in `shell-*.ts`), receipt format/parse (`gate.ts`), recovery
  helpers (`tool-recovery.ts`), compaction merge (`store-events.ts:6-57`), diff (`diff.ts`),
  run search (`run-search.ts`). See `docs/rattle-backend-plan.md:108-111`.

## Coupling and known structural debt

- Engine split uses a relay hub: `engine-context.ts` (178 lines) imports 5 engine modules
  (`engine-fx`, `engine-runtime`, `engine-writes`, `engine-connection`, `engine-turn`) and
  builds seven context objects. All engine context shapes live once in server-side
  `server/src/engine-types.ts` (209 lines): `EngineContext` is the master field set, `EngineHost`
  and the 12 `*Ctx` aliases across 11 engine modules are documented `Pick` aliases (`LifecycleCtx` narrows
  `finishBrokenTurn` to `"idle" | "error"`; `EngineStateCtx` adds `fxVersion`/`fxReady`), and
  `EngineEmit` is defined there. Context types stay server-side because they carry `Store`,
  `AcpConn`, `Runtime` and `PermissionWaiter`; web never imports them. No import cycles found.
- `server.ts` is 271 lines after B34 (270 after B21 slice 1 moved the three project read routes into
  `routes/projects.ts`, 80 lines); remaining API routes (SSE, sessions, mutations, misc GET) stay
  inline until later slices. `tools.ts` imports `shell.ts` mid-file (`:82`) and is a grab bag;
  `shell.ts` is a 3-line re-export barrel. B21 slice 4 mapped `web/src/lib/tools.ts` (`lib`,
  `ide` and `components/fleet` users) and the shell code against these rules; the orchestrator
  closed placement as Option 1 (keep current placement; no documented rule demands a move and
  moving would add cross-layer imports for no behaviour gain), leaving the mid-file import and
  barrel unchanged.
- Web layering (explicit after B21 slice 6; ProofDetail Option 2 landed): `web/src/ide/` is the
  screen layer; house components and shared visual primitives live in `web/src/components/`.
  Screens may import components; house components must not import screen helpers. Base `7f88d4f`
  had 7 edges between `ide/` and `components/fleet/`: 4 `components/fleet/` -> `ide/`
  (`FleetParts.tsx:13`, `FleetThread.tsx:13`, `TurnProof.tsx:4` to `@/ide/Marks`;
  `TurnProof.tsx:5` lazy `@/ide/ProofDetail`) and 3 `ide/` -> `components/fleet/`
  (`Transcript.tsx:1` `FleetThread`; `PermissionCard.tsx:6`, `RunChanges.tsx:6` `DiffView`). Slice 6
  moved the shared `ide/Marks.tsx` to `components/Marks.tsx` (byte-identical, 76 lines; exports
  `CrownMark`, `VerdictStamp`), updated 9 consumers and registered `Marks` in
  `web/scripts/role-coverage.mjs`. Option 2 inverted the last reverse edge: `ProofDetail` stays in
  `ide/`, `TurnProof` accepts a required `ProofRenderer` prop, and `Transcript` passes the lazy
  `ProofDetail` component through `FleetThread` into `FleetCtx`/`TurnProof`. Now 3 cross-folder
  edges remain, all `ide/` -> `components/fleet/`, and **zero** `components/fleet/` -> `ide/`
  edges; `server/test/web-layering.test.ts` guards this and the required renderer type.
  `ProofDetail` keeps its Cult UI `Expandable` screen credit in `npm run roles`.
- Web state views (explicit after B21 slice 7): `AppScreen` receives one flat typed
  `AppScreenProps` object (`web/src/ide/AppScreen.tsx:19-71`; 51 fields after slice 7, base
  `e311ed6` had 53). Group only a field set that an existing typed hook returns as one bundle
  and `App.tsx` only forwards; today that is `appTheme: AppTheme` from `useAppTheme`
  (`{ themeMode, setThemeMode, theme }`). Do not merge independent props into catch-all objects
  or a context, and keep leaf child props unchanged. The slice 7 inventory and reasons are in
  BACKLOG B21.
- Server/web tool-input string key lookup and array join are shared in neutral
  `shared/tool-input.ts` (B21 slice 2), while `diff.ts` and `web/src/lib/tools.ts` keep their
  real policy differences (empty-string handling, raw command strings, `input`/`argv`/`commands`,
  array and return-type rules). Search whitespace flatten and the 48/150 snippet window are
  shared in `shared/search-text.ts` (B21 slice 3), while `web/src/lib/search.ts` and
  `run-search.ts` keep their different input handling, clipping (web none, server 24k per
  event), limits, title/proof/tool text, ordering and truncation rules; API types are mirrored
  manually (`server/src/types.ts` vs `web/src/lib/types.ts`). A wider shared layer needs an
  owner decision.
- Hot paths still read/compact full event logs synchronously (`engine-events.ts:77-83`,
  `store-events.ts:171-201`, `run-search.ts:158-236`). Rattle bridge calls use async spawn
  (`kernel-spawn.ts`) with 5 s policy / 8 s gate timeouts; sync helpers remain only for the
  synchronous parity/unit suites.

## Invariants

- Loopback guard, JSON content-type for mutations, path confinement, secret refusals (incl. `.config/gh`).
- Workspace reads open non-blocking and reject non-regular files; file writes replace via a same-directory temp file with mode preservation, same-inode check, atomic rename and cleanup; snapshots come from bytes read at approval/execution time, never previews, and none for denied or no-op edits.
- State only in `~/.local/share/fleet-ide/`; data dirs 0700 and state/log/compaction/snapshot files 0600; atomic state/event writes; corrupt state quarantined; unreadable state aborts load untouched; failed state saves retry while dirty.
- Event append failures set `logs.incomplete` in `/api/health` and `/api/state`, emit one live warning notice per episode, and clear on the next successful append with a persisted recovery warning; lesson helper is bounded at 15 s with SIGTERM/SIGKILL and a 1 MB output cap.
- Daemon shutdown awaits fx child exit (SIGKILL after bounded grace, timer referenced); no child survives stop and normal stops stay prompt; `probeFxVersion` uses the same escalation.
- Event seq monotonic; paged replay dedupes by seq and replays meta + page + live tail.
- Source labels honest: `rattle` only when the binary ran and returned a valid result.
- Main protected: branches + PR + green CI; Kairos tokens/motion only.
