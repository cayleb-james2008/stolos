# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.3.0] — 2026-12-20

Maintainability splits, measured performance work, cross-run search and the first proved Rattle
policy kernel.

### Added

- **Paged session replay.** Long runs load the newest 300 compacted events first; **Load earlier
  history** fetches older pages through `GET /api/sessions/:id/events?before=&limit=` (max 1000).
  Early `commands` lists and latest `usage`/`config`/`gate` metadata travel as `metaEvents`, and
  an unbounded per-run live-event tail keeps recent events across page rebuilds. On a
  10,000-event synthetic run: events returned 10,000 -> 300, session API bytes 2,947,986 ->
  88,778, browser open 7,623 -> 2,082 ms, DOM nodes 505,565 -> 15,717, JS heap after GC
  852.7 -> 34.0 MB. `eventsPage` still reads and compacts the full log per request, so daemon
  RSS is not reduced.
- **Cross-run search.** `GET /api/search/runs?q=&limit=` and a **This run / All runs** toggle in
  the run search sheet; all-runs results group by run and open the selected run. Bounds: 8 hits
  per run, 5,000 events per run, 100 runs and 20,000 events globally, 24 KB text per event, 80
  array items, depth 6; clipping or omitted work sets `truncated`. Measured on 20 runs x 1,000
  events: common-term median 1.5 ms, no-match 6.4 ms. The browser suite now asserts the All runs
  flow (38 checks).
- **Rattle `fleet-policy` v1 (permission decisions).** `core/rattle/policy/policy.rt` reads a
  canonical tab/line request file and decides permission options; `server/src/policy.ts` is the
  TS mirror with bounded request serialisation (64 options, 512-char fields, 32 KB), user-only
  temp file, 5 s timeout, honest `rattle`/`ts` source labels and `/api/health` policy info.
  `server/test/policy-core.test.ts` holds a 16-case parity table; `npm run core:prove` builds
  `//:fleet_gate` and `//policy:fleet_policy` through Bazel proof rules, checks both parity
  tables and installs both binaries and theorems. Local proved policy binary sha256
  `cfdb2eed...`, theorem `da08432e...`; gate unchanged `5d251fdc...` / `87cc3773...`. Rattle is a
  research preview, not production ready, and its compiler, AnTT checker and unproved stdlib
  modules stay trusted; parity is tested, not proved.

### Changed

- Split oversized modules without behavior change: engine stages 1-2 (including turns,
  permissions, recovery, notifications and events), `App.tsx`, tools/shell, Dialogs, server HTTP,
  store, web run-view and UI kit (expandable/morphing dialogs); the unused `Dialogs.tsx` barrel is
  gone. All TypeScript modules are at or near 300 lines (`web/src/tokens.css` stays one token
  sheet; `server.ts` is 313 lines).
- Split the web bundle with `React.lazy`/`Suspense`: secondary dialogs, sheet bodies and the
  active-run shell load on demand. Initial main JS 1,075.79 -> 541.56 kB raw (334.38 -> 173.33 kB
  gzip), initial JS transfer 1,076,096 -> 541,866 B, FCP median 172 -> 76 ms and load median
  146 -> 53 ms on local loopback; total JS across chunks rises slightly (1,130,883 ->
  1,141,112 B raw) from chunk overhead.
- README rewritten to the repository standard (summary line, install, features, limits) and a
  new `INSTALL.md` for agent and manual installs; docs line counts, module maps and test counts
  now match the code (168 tests).
- CI pins `actions/checkout` and `actions/setup-node` to commit SHAs, drops persisted checkout
  credentials, and caches Playwright Chromium by `web/package-lock.json` hash; the install and
  browser suites still run on every job so a cache miss cannot hide a failure.
- `AGENTS.md` carries the shared repository standard and no longer names a machine path.
- Dependency audit: `npm audit` in `web/` reports 0 vulnerabilities.

### Fixed

- Loading earlier history no longer drops live events older than the 800-event buffer or loses
  early slash commands and usage/config/proof state on long paged replays.
- The desktop focus sheet can be dismissed programmatically after opening a cross-run search
  result; the phone drawer already could.

## [0.2.0] — 2026-12-19

Kairos visual restyle and Rattle backend plan release.

### Added

- Kairos visual system (ADR 0010): near-black Night Press and cool-paper Day Press themes with a
  faint token grid, neon mint/cyan and hot pink signal accents, small uppercase monospace
  headers, compact glow dots, thin curved and dotted arcs, radar visual on the start plate,
  context dot matrix and progress-ring glows, and an activity sparkline/arc in the run rail.
  Existing layout, controls, density and flat-surface rules are kept.
- Rattle backend plan (`docs/rattle-backend-plan.md`, ADR 0009, `core/rattle/README.md`):
  current `.rt` inventory (gate only), target module and interface boundaries for the Fleet
  backend, the React front-end protocol, build and CI cost, and the staged adoption order
  (`fleet-policy`, `fleet-receipt`, `fleet-coordinator`). Only the existing Bazel-proved gate is
  adopted now; further `.rt` runtime modules wait for a supported build and release path.
- Background run finish notices: a proof (`gate`) for a run that is not on screen shows a
  toast with the verdict, summary and an **Open run** action. Active-run proofs do not toast.
- Compact sessions sheet: on phones and narrow tablets, choosing a run, project or menu action
  now closes the sessions drawer.

### Changed

- Shell surfaces and the start plate use transparent backgrounds so the Kairos grid shows
  through, while the run header keeps its flat `board` band for edge alignment.
- Status dots in the sidebar, top bar and start plate now reflect daemon connection and `fx`
  readiness instead of always showing green; the context ring uses warning and error glow
  variants.
- Flat overlays: added a `--scrim` token and removed `backdrop-blur-xs` and hardcoded
  `bg-white/40` / `bg-black/40` / `bg-black/80` overlay colours; `.tone-raised` is now a
  flat surface.

### Fixed

- Unfinished agent tool steps (`pending` / `in_progress`) become failed with a clear reason
  when a turn ends, when the connection exits or closes, when a cancel grace detaches the
  engine, and when a daemon restart closes an interrupted turn. Replay no longer shows a
  forever-"Running" card beside an idle or interrupted header; receipts and gate verdicts
  are unchanged.
- Reopening the active run or reconnecting the daemon connection no longer wipes the
  composer draft or attached images for that run.
- The start plate no longer causes horizontal page overflow at 1024, 1280 or 1440 px, and
  stale palette comments were removed.

## [0.1.1] — 2026-12-19

Hardening and onboarding release. The v0.1.0 tag still carries the original
Apache-2.0 licence text; from v0.1.1 the project is MIT (see ADR 0006 amendment).

### Added

- Proof sheets for NEEDS_CHECK/FAILED offer a one-click follow-up prompt (prefilled
  in the composer); the telemetry rail offers Compact context at high usage.
- fx readiness reporting (`fx.ready` in state/health) with setup guidance in the start
  plate and sidebar when the engine binary is missing.
- Typed workspace paths in the folder browser (`/…` or `~/…`) for folders outside the
  home subtree.
- Persistent disconnected banner (composer blocked) when the daemon connection drops,
  clearing automatically on reconnect.
- CI: full-history gitleaks secret scan and the render-check product gate against an
  isolated seeded daemon; Dependabot groups npm minor/patch updates.

### Changed

- Removed 17 never-imported web dependencies (lockfile 572 lines smaller).
- Agent payloads are bounded at ingest: 16 MB ACP line cap, 200 KB tool-text truncation
  (tail kept for outputs so exit-status parsing is unaffected), 256 KB prompt cap,
  2 MB agent fs-read cap.
- Huge folder listings stop after the entry cap instead of resolving every entry first
  (40,000-entry folder: ~1.4 s → ~0.09 s measured); session-log reads are cached by
  file size+mtime.

### Fixed

- Launcher: a custom `FLEET_IDE_PORT` now reaches the window (it previously opened
  4780), python3 resolves from PATH, Node >= 26 is checked, and `stop` no longer
  claims success while the daemon still runs.
- A daemon started before `npm run build` now serves build instructions at `/`
  instead of a bare JSON 404.
- Agent file writes (`fs/write_text_file`) refuse secret workspace files in every
  mode, mirroring the existing read guard; snapshot restore refuses while a turn is
  running and rejects corrupt payloads instead of truncating the target file.
- State saves and session-log appends fail soft (logged) instead of killing the
  daemon on transient filesystem errors.
- Removing a run tombstones it during the close so a concurrent prompt cannot
  resurrect it; compact/rename/prompt can no longer interleave on one engine session.
- Composer drafts no longer leak across runs.
- Selecting a project with no runs opens a fresh run there instead of dropping back
  to the folder picker.
- Masked-exit compound shell commands (||, pipelines, negated commands) no longer
  count as checks, and secret-name coverage now includes token/wallet/seed/private
  credential-shaped data files.

## [0.1.0] — 2026-12-19

First public release. Fleet IDE is a local-first agentic IDE: a loopback daemon, an `fx acp`
engine per run, and a proof gate that only counts real verification commands.

### Added

- Three-column IDE screen (projects/sessions left, agent chat centre, context/proof/method/skills
  right) in flat Night Press / Day Press themes.
- Permission cards with diffs, working-folder display, and expandable full review previews;
  nothing is edited or executed before approval.
- Honest proof receipts: only verification commands count as checks (read-only inspection,
  navigation and file-mutating commands never do), no-op writes are not edits, and every turn
  leaves an inline proof card plus a receipt sheet (VERIFIED / NEEDS_CHECK / FAILED / NO_CHANGES).
- Proof-gate core in Rattle (`core/rattle/src/main.rt`) with a TypeScript mirror fallback;
  `npm run core:prove` builds the Bazel-proved verdict locally. Off the author's machine the
  mirror is used and labelled as such.
- Workspace files sheet (confined, hidden/secret-safe read-only preview), workspace content
  search, and run (transcript) search.
- Image attachments (PNG/JPEG/WebP/GIF, paste/paperclip) sent as ACP image blocks and replayed.
- Undo snapshots of edited files with confirmed restore from the Changes sheet.
- Run changes sheet grouping every changed file with its approved diff, including shell writes.
- Restart recovery (open turns/permissions closed honestly, monotonic event seq), idle engine
  eviction, event-log compaction for long runs, and cross-window removal broadcasts.
- Deterministic browser suite (`npm run e2e`, isolated daemon + fake fx) covering the full
  user path, plus the render-check gate for first-fold questions, spacing, contrast and controls.
- GitHub Actions CI: unit tests, typecheck, build, role coverage, and the browser suite in
  mirror mode (the proved core is a local artifact and is never claimed by CI).

### Notes

- The daemon binds to `127.0.0.1` only. Engine login belongs to `fx`; no credentials are stored.
- State lives in one folder (`~/.local/share/fleet-ide/`); there is no database.

[Unreleased]: https://github.com/cayleb-james2008/stolos/compare/v0.3.0...HEAD
[0.3.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.3.0
[0.2.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.2.0
[0.1.1]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.1.1
[0.1.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.1.0
