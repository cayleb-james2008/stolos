# Backlog

Prioritized: owner-visible gaps first, then reliability/security, then polish. One item per
iteration. Status: `ready`, `doing`, `blocked-owner`, `done`. Evidence at main `b6ce2ee`
(2026-12-20 audit); older items cite the main at their time.

## Owner-visible gaps

### B01 — Search and All runs available from an empty run
- **Status:** done (PR #44, merge `1e598ba`, iteration 2026-12-20)
- **Why:** A fresh run has no Search button because the trigger is gated on
  `transcript.items.length > 0` (`web/src/ide/ChatHeader.tsx:177-190`). All-runs search cannot be
  reached from the most common starting state, although README advertises run-header search.
- **Scope:** Make the run-search trigger available for every existing run, including an empty one,
  and keep the sheet usable with zero items. No new search features.
- **Done test:** e2e opens a new empty run, sees and opens the search trigger and All runs
  (`npm run e2e`), plus `npm test`, typecheck, build, roles, seeded render-check all pass.

### B02 — Bring README and GitHub presence to taste-skill polish (queued by owner)
- **Status:** done (PR #46, merge `95b10da`, iteration 2026-12-20)
- **Why:** A newcomer cannot understand in one read why to use Stolos or how it works. README opens
  with etymology (`README.md:8-13`), lists features before audience (`:42-73`), uses undefined
  terms (Fleet Method, proof receipt, gate, Night Press, Day Press, Kairos, Rattle, ACP), has no
  real screenshots or diagrams, and its only proof of product is git-ignored `web/.shots/`.
  Benchmark: https://github.com/Leonxlnx/taste-skill (one-line value, one install command,
  desktop+phone visual grid, FAQ/security/changelog/contributing).
- **Scope shipped:** Rewrote README in first-time order (lead line + tagline, why, quickstart,
  screenshots grid, how it works with run and architecture Mermaid diagrams, verified vs not,
  limits, docs links); defined internal words at first use; added 4 real screenshots under
  `docs/images/` plus `social-preview.png`; updated GitHub description, homepage and topics.
  Remaining GitHub hygiene (applying custom social preview, wiki, PR template, issue config) is
  B20. Docs links must stay valid.
- **Done test:** README has bold one-sentence value, install command near top, defined terms,
  ≥4 real screenshots (desktop/phone × light/dark) and diagrams committed; 0 broken links;
  render-check/e2e unaffected; independent review checks images contain no private paths and
  match the UI.

### B03 — Phone run header compact
- **Status:** done (PR #48, merge `85ca9b5`, iteration 2026-12-20)
- **Why:** At 390×844 the top bar plus run header took 339 px (~40% of the viewport): proof card
  and meta always rendered on phone (`web/src/ide/ChatHeader.tsx:98,195-229`). Seen in the B02
  `docs/images/run-phone-light.png` and `run-phone-dark.png` screenshots.
- **Scope shipped:** Phone-only (`max-sm:`) grid in `ChatHeader.tsx`: one identity row (workspace
  files trigger + status pill), title, status/activity, meta with Changes/Search icon controls,
  single-row proof card opening ProofDetail; desktop layout unchanged.
- **Done test:** Header measured 135 px at 390×844 (was 291 px header / 339 px with top bar),
  153 px at 320 px (wraps, all controls reachable), 245–269 px at 768 px (unchanged tablet
  layout), 141 px at 1440×900 (unchanged); no horizontal overflow; render-check and e2e pass;
  phone screenshots replaced, desktop screenshots pixel-identical.

### B04 — Settings shows the real daemon port
- **Status:** done (PR #50, merge `066f54a`, iteration 2026-12-20)
- **Why:** Settings showed hardcoded `127.0.0.1:4780` (`web/src/ide/dialogs/SettingsDialog.tsx:188`)
  even when `FLEET_IDE_PORT` was different.
- **Scope shipped:** `/api/state` (the payload the web app already fetches) now includes
  `server: { host, port }` from the listening socket; Settings renders `{host}:{port}`. No new
  setting, no copy/theme changes; B04b remains untouched.
- **Done test:** Server unit test asserts `/api/state.server` on a random non-default port and
  that it is not 4780; e2e Settings check asserts `127.0.0.1:<actual e2e port>` is shown and
  `4780` is absent (e2e now 40 checks). `npm test` 168/168; typecheck, build, roles, e2e 40,
  seeded render-check pass.

### B04b — Settings copy: theme names and permission-mode wording
- **Status:** done (PR #94, merge `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`, iteration 2026-12-20)
- **Why:** The app told users two wrong things: a theme name docs did not use ("Paper / Night"
  while docs say Day Press / Night Press), and a permission mode claiming "Full access never
  asks" while Stolos only auto-approves client `fs/write_text_file` writes (in `auto` and
  `full-access`) and shell approval depends on fx permission requests and Stolos policy
  (`server/src/engine-request.ts:133-137`, `server/src/engine-connection.ts:39`).
- **Scope shipped:** Copy-only pass in `web/src/ide/dialogs/SettingsDialog.tsx`, `README.md` and
  `docs/adr/0002-flat-night-press-visual-system.md`. Theme labels are System / Day Press / Night
  Press; the description names Day Press and Night Press; internal `system`/`light`/`dark` ids
  and `fleet-ide-theme` storage key are unchanged. Settings and README use the same permission
  sentence: Ask asks before file edits made through Stolos; Auto and Full access skip those file
  edit approvals; shell command approval follows the `fx` permission requests and Stolos policy.
  No behavior or default change; PR #54 look unchanged. Implements O-12 (permission-mode wording,
  D-12) and O-13 (theme naming, D-13).
- **Done test:** e2e 59 checks adds rendered Settings Day Press / Night Press label and copy
  assertions, exact permission-mode copy, light/dark apply and reload persistence;
  `server/test/docs-claims.test.ts` pins README/Settings theme and permission copy plus the ADR
  0002 theme names (unit total stays 251). Revert proofs: old theme copy fails e2e `Settings
  names Day Press and Night Press`; old permission copy fails e2e `Settings uses the agreed
  permission-mode copy`; old Settings copies and old ADR line fail `docs-claims.test.ts`.
  `npm test` 251/251 with proved binaries, typecheck, build, roles, e2e 59/59, seeded
  render-check PASSED, design baseline 2 findings, links 39 files/40 links/0 broken.

### B05 — Readable all-runs proof snippets
- **Status:** done (PR #51, merge `25bd7c5`, iteration 2026-12-20)
- **Why:** Cross-run search snippets included raw receipt tokens (`end_turn`, `edit`, `check`),
  because `receiptText` was joined into searchable and displayed text (`server/src/run-search.ts`).
- **Scope shipped:** Gate events still match against verdict + summary + raw receipt text, so
  receipt-keyword search semantics are unchanged; the returned Proof snippet is plain prose
  built from verdict, summary, structured edits/checks, with a safe fallback for legacy
  receipt-only stored events. No raw receipt header/tokens in snippets. Response contract
  unchanged; e2e now checks plain snippets (41 checks).
- **Done test:** `server/test/run-search.test.ts` proves `end_turn`, `edit` and `check` still
  match a Proof result and the snippet has plain words with no raw receipt tokens (incl. legacy
  receipt-only event). e2e fills `end_turn` in All runs, waits for the Proof result and asserts
  no `end_turn`/`fleet-gate-receipt` and plain "Last check passed" prose, with no retry loop.
  `npm test` 169/169; typecheck, build, roles, e2e 41, seeded render-check pass.

### B06 — Vault memory path handling
- **Status:** done (PR #96, merge `43a7374887028cae27feb222765c462dab1ca9ec`, iteration 2026-12-20)
- **Why:** Every turn read fixed `~/Work/vault/decisions.md` and `lessons.md` and injected literal
  "(decisions.md not available)"/"(lessons.md not available)" when missing (`server/src/method.ts:38-67`),
  environment-specific and not stated in README requirements. Project note was not read although
  the kernel told the agent to read it (`server/src/method.ts:18`).
- **Scope shipped:** D-07 applied. Persisted setting `vaultPath` (`state.settings.vaultPath`, exposed
  on `/api/state`, saved by `POST /api/settings`) and env `FLEET_IDE_VAULT`, with default
  `~/Work/vault`; precedence saved setting > env > default. Settings → Method → Vault path control
  shows the real default and an inline error alert. Absent vault files omit their section and all
  placeholder text is gone. Project-note mismatch fixed by stopping the kernel from telling the
  agent to read a project note (removed from rule 1, rule 12 and the Orient hint): no project-note
  reader or convention exists, and adding one would be a new memory system; the copy change is the
  smaller honest fix. Configured relative, missing non-default, secret, unreadable or unsafe vault
  paths fail visibly with status 400 at point of use using the existing `expandHome`,
  `isSecretWorkspaceRoot`, `isSecretWorkspacePath` and `openReadFileNoFollow` rules; the missing
  default vault stays optional; the prompt is built before any fx child or log is created.
  README requirements/limits and INSTALL document the requirement, setting/env names, default,
  precedence and failure behaviour. Lesson recording (Retro) still uses the fleet helper; this
  item covers the memory read path only. No new memory system.
- **Done test:** `server/test/method.test.ts` covers present/partial/absent-vault files, absent
  default vault dir, custom saved/env paths and precedence, no parenthetical placeholder leaks,
  relative/missing/secret/unreadable configured paths and symlinked vault files.
  `server/test/server.test.ts` covers settings API refusal and persistence; `server/test/engine.test.ts`
  proves the saved setting reaches the session prompt and an invalid vault fails visibly;
  `web/scripts/e2e.mjs` 60 checks asserts the rendered Settings vault path control with default
  `~/Work/vault`; `server/test/docs-claims.test.ts` pins README/INSTALL vault claims and Settings
  default wiring. Revert proofs failed placeholder leak, project note, absent section, relative
  path, secret vault, API refusal, engine wiring, UI control, UI default helper and README doc
  claim. `npm test` 258/258 with proved binaries (256 pass + 2 skipped in CI), typecheck, build,
  roles, e2e 60/60, seeded render-check PASSED on free port 45913, design baseline 2, web audit 0,
  links 39 files/40 local links/0 broken.

### B07 — Real `fx` login guidance and real-engine smoke
- **Status:** done (PR #98, merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`, iteration 2026-12-20)
- **Why:** Start warning checked only `state.fx.ready === false` (binary missing/non-executable), not a
  failed login (`server/src/engine-fx.ts:52-66`, `web/src/ide/StartPlate.tsx:32-37`); a logged-out
  fx fails only when a run starts. No test used real `fx` (all fake-fx:
  `server/test/engine.test.ts:13-14`, `web/scripts/e2e.mjs:16-17`).
- **Scope shipped:** D-08 applied. No login probe, token read, or network call added; `fx.ready` still means the binary exists and is executable. Start page neutral line, README and INSTALL state: "Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error." Start warning stays gated by `state.fx.ready === false`; warning copy says fx was not found or is not executable, install fx, restart Fleet IDE (no login command claim); Sidebar copy matches. No fake login state field. Added optional local `npm run smoke:fx` (`scripts/smoke-real-fx.mjs`): isolated daemon on a free loopback port, temp workspace/data and empty temp vault under `~/Work/scratch`, nonexistent temp web root, never in CI, skips cleanly with exit 0 when fx is missing or not executable before creating scratch or spawning anything, documented in README/INSTALL/header. Real fx exists on this machine: `fx 0.0.21` at `/home/cayleb/.local/bin/fx`; smoke run 2026-12-20 completed one isolated turn (`stopReason end_turn`, session `idle`, `PASSED: real fx smoke completed one isolated turn`, exit 0; agent reply began with a skill discovery warning about `~/.agents/skills/omarchy` links, clipped at 500 chars).
- **Done test:** `server/test/fx-guidance.test.ts` (2 tests) proves the start page copy and warning gate/neutral line; `server/test/engine-guards.test.ts` proves `fx.ready` true only for an existing executable and false for missing and chmod-644 non-executable binaries; `web/scripts/e2e.mjs` 61 checks proves the rendered start copy and no warning for healthy fake fx; `server/test/docs-claims.test.ts` pins README (both Requirements and Limits), INSTALL and StartPlate wording plus no smoke in CI; `server/test/fx-smoke.test.ts` (2 tests) proves missing-fx skip exit 0 with no scratch/run and proves the smoke uses an empty temp vault and avoids web/dist. Revert proofs failed start copy, warning gate, non-executable readiness, README wording, smoke skip exit and smoke vault isolation. `npm test` 262/262 with proved binaries (260 pass + 2 skipped in CI), typecheck, build, roles, e2e 61/61, seeded render-check PASSED on free port 56887, design baseline 2, web audit 0, links 39 files/40 local links/0 broken.

## Reliability and security

### B08 — Refuse project roots inside secret directories
- **Status:** done (PR #52, merge `e19d189`, iteration 2026-12-20)
- **Why:** Secret-directory check was relative to a project root; a root that was itself `~/.ssh`,
  `~/.git` or an `.env*` directory could bypass it (`server/src/server.ts`, `server/src/store.ts`,
  `server/src/util.ts`).
- **Scope shipped:** New `isSecretWorkspaceRoot(folder)` checks normalized lexical and
  symlink-resolved paths for `SECRET_DIRS` and `.env*` segments. `Store.addProject` refuses with
  status 400; `Store.load` drops stored secret-root projects and their sessions from memory
  without touching user files; `listProjects`/`getProject` re-check on read so API/engine read
  routes refuse injected secret records. Tests cover `.ssh`, `.git`, `.env`, `.env.local`,
  subdirectories, symlinks and symlinks to `.env*`, load/read refusal, API 400/404, and a normal
  project still working.
- **Residual bypasses:** existing path TOCTOU remains (directory/ancestor swapped after the
  check and before open; tracked in B15); the block list is finite (`SECRET_DIRS` plus `.env*`),
  so unlisted sensitive directory names are not covered by design.
- **Done test:** `npm test` 171/171 (0 skipped); typecheck, build, roles, e2e 41, seeded
  render-check pass; security reviewer found the `.env*` root gap in review, fixed before merge
  and re-reviewed safe.

### B09 — User-only temp permissions for gate receipts
- **Status:** done (PR #53, merge `aaf0544`, iteration 2026-12-20)
- **Why:** `evaluateReceipt` created its temp dir/file with default mode (`server/src/gate.ts`),
  exposing paths/commands; policy bridge already used `0700`/`0600` (`server/src/policy.ts`).
- **Scope shipped:** New shared `writePrivateTempFile(dir, prefix, content)` in `server/src/util.ts`
  (no duplicated logic): creates/tightens the temp dir to `0700` (including pre-existing dirs from
  older runs), creates the unique temp file exclusively (`wx`) with `0600`, then chmods the file
  `0600` before the core spawns. Both `gate.ts` and `policy.ts` use it; gate cleanup and TS fallback
  labels are unchanged. Tests in `server/test/gate.test.ts` (Linux-gated) use a fake core to
  capture live dir/file mode bits (`700`/`600`) during the spawn, pre-existing `0755` dir
  tightening, receipt content and temp-file removal. Gate/policy parity suites still pass.
- **Residual note:** `chmodSync(dir)` follows a directory symlink if an attacker could create the
  owner-controlled temp dir path first; paths live under owner-controlled core/store dirs and the
  temp file uses exclusive `wx` creation. No settings, UI or user-visible copy changed.
- **Done test:** `npm test` 172/172 (0 skipped); typecheck, build, roles, e2e 41, seeded
  render-check pass; security reviewer safe to merge.

### B10 — Bound daemon sync log reads and search cost
- **Status:** done (PR #55, merge `bb6977c`, iteration 2026-12-20)
- **Why:** Full event logs were read and compacted synchronously per paging/search request
  (`server/src/store-events.ts`, `server/src/engine-events.ts`, `server/src/run-search.ts`); up to
  32 sessions were read and event-cached.
- **Scope shipped:** `EventLog` now has a stat-validated compacted-event cache for paging/replay
  (fingerprint: dev, ino, size, mtimeMs, ctimeMs; explicitly invalidated after append, compact
  rename, `forget` and missing files) and bounded raw/compacted caches (raw: 32 sessions / 20k
  events / 8 MB source; compacted: 8 sessions / 60k events / 24 MB source; oversized logs are
  returned without caching). `readEvents(id, limit)` scans backward in chunks for the last valid
  raw events, and search asks for `maxEventsPerSession + 1` so its last-N/truncation semantics are
  unchanged without parsing the whole log. No protocol or client-visible change.
- **Measured (50k synthetic events, in-suite `npm test`):** cold page 45.7 ms, 20 warm pages
  25.2 ms, search 6.4 ms, total 77.3 ms, RSS delta 59.8 MB, heap delta 15.2 MB. Test bounds:
  cold <5000 ms, warm20 <2000 ms, search <2000 ms, total <8000 ms, RSS <200 MB, heap <160 MB.
- **Residual:** logs over 24 MB of source are still read and compacted per request without
  caching, and one very large single event line can grow the tail-scan carry buffer to that line.
- **Done test:** `npm test` 176/176 (0 skipped); typecheck, build, roles, e2e 41, seeded
  render-check pass; independent reviewer safe to merge.

### B11 — Bound SSE buffering and daemon memory on slow clients
- **Status:** done (PR #56, merge `f92d51a`, iteration 2026-12-20)
- **Why:** Per-client SSE queues had no cap (`server/src/event-stream.ts`); a slow client could
  grow daemon memory without limit.
- **Scope shipped:** `MAX_SSE_BUFFERED_BYTES = 1_000_000` per client; every event and ping frame
  checks `res.writableLength + frame bytes` before writing. At the cap the server clears the ping,
  unsubscribes the client, and destroys its response/socket (`res.destroy()` plus socket). Cleanup
  is idempotent and runs on req/res close and error. Healthy clients keep independent state and
  receive every event without drops. No protocol/UI change; no settings or copy changes.
- **Client behavior on drop:** EventSource sees `onerror`, shows the existing disconnected banner
  (`web/src/ide/AppScreen.tsx:186-189`) and blocks the composer, then auto-retries (`retry: 1500`).
  The next `hello` handler (`web/src/ide/appEvents.ts:52-62`) reloads `/api/state` and reopens the
  active run, so there is no stuck spinner; the e2e reconnect path (banner clear, draft kept)
  still passes. A dropped client does not get a custom error message because its socket is not
  draining; reconnect + state resync is the honest signal.
- **Tests:** New `server/test/event-stream.test.ts` uses a real HTTP server and paused raw socket:
  emits 32 KB events faster than the paused client reads, asserts queued bytes never exceed the
  cap, slow response/socket are destroyed and unsubscribed, and a healthy client still receives
  all events before and after the drop. Focused test 1/1; `npm test` 177/177 (0 skipped).
- **Residual note:** Memory is bounded by the cap plus OS socket buffers; a client that keeps
  reconnecting while still slow will be dropped again each time (honest loop, bounded per client).
- **Done test:** `npm test` 177/177 (0 skipped); typecheck, build, roles, e2e 41 (including
  reconnect), seeded render-check pass; independent reviewer safe to merge.

### B12 — Expose policy source/hash in runtime events
- **Status:** done (PR #57, merge `75463d1`, iteration 2026-12-20)
- **Why:** `evaluatePermission` returned `source`/`policyHash` (`server/src/policy.ts`), but
  `engine-permissions.ts` emitted `permission.resolved` without them, so runtime events and replay
  could not show whether the Rattle policy kernel or the TypeScript mirror decided.
- **Scope shipped:** both evaluated `permission.resolved` paths (fs write and normal option) now
  carry `source` and optional `policyHash` from `evaluatePermission`; cancel/recovery/teardown
  events still omit them. Types on server/web make the fields optional so old stored events parse
  and replay unchanged (missing fields leave `lastPolicy` null and show no label). Transcript
  replay keeps the latest valid policy decision. `ChatHeader.tsx` shows one small label in the
  existing wrapping meta row: `Policy: Rattle core · <first 8 hex>` (full hash in title) or
  `Policy: mirror`; no label for legacy events. No new panel, no layout churn, PR #54 unslop
  tokens/spacing/icons/copy kept.
- **Tests:** new `server/test/policy-events.test.ts` uses a fake policy kernel script via
  `FLEET_IDE_RATTLE_POLICY` to assert `source: "rattle"` and a 16-hex `policyHash` on both
  fs-write and shell paths, and a missing binary to assert `source: "ts"` with no `policyHash`;
  `server/test/reduce.test.ts` covers legacy/malformed events and both new labels in replay.
  Tests pass with or without local Rattle binaries; `npm test` 180/180 (0 skipped).
- **Caveat:** seeded render-check has no permission decision, so the label itself was verified by
  code inspection of the wrapping/truncating meta row, not rendered at 390 px in that check.
- **Done test:** `npm test` 180/180 (0 skipped); typecheck, build, roles, e2e 41, seeded
  render-check pass; independent reviewer safe to merge.

### B13 — Complete Rattle fallback and timeout tests
- **Status:** done (PR #58, merge `45afdb5`, iteration 2026-12-20)
- **Why:** Parity tables covered verdicts but not timeout, non-zero exit, malformed stdout or
  malformed request for both kernels (`server/test/policy-core.test.ts`,
  `server/test/gate-core.test.ts`).
- **Scope shipped:** Added 8 tests (180 -> 188) with fake kernel scripts for both gate and policy:
  timeout at the existing bounds (gate 8 s, policy 5 s; `exec sleep 10` proves the bound was
  waited), non-zero exit with valid-looking stdout, malformed stdout (garbage, missing line,
  wrong values/case, empty), and malformed request (bad receipt reaches gate fake and falls back;
  unencodable policy request uses TS mirror and never invokes the binary). Each asserts
  `source: "ts"`, no core/policy hash, mirror result/summary/reason, and no bogus output leak.
  Temp dirs are cleaned, fake binaries are env-overridden, and parity test dirs are cleaned in
  `finally`. No production code or timeout bounds changed; no real gap found.
- **Done test:** `npm test` 188/188 (0 skipped); with nonexistent core/policy binaries 186 pass +
  2 expected parity skips; typecheck, build, roles, e2e 41, seeded render-check pass; independent
  reviewer safe to merge.

### B14 — Fix launcher stop fallback
- **Status:** done (PR #59, merge `eea2495`, iteration 2026-12-20)
- **Why:** `ensure_server` falls back to `nohup` when `systemd-run` is absent (`bin/fleet-ide:41-47`)
  but `stop` only calls `systemctl --user stop` and then fails "daemon is still running"
  (`bin/fleet-ide:68-76`); systemd-run failure is swallowed with `|| true` (`:41-44`).
- **Scope shipped:** `bin/fleet-ide` records nohup pids in
  `${XDG_STATE_HOME:-$HOME/.local/state}/fleet-ide.pid`, reports a failed `systemd-run` and falls
  back explicitly to nohup (`fleet-ide: systemd-run failed; falling back to nohup` on stderr), and
  `stop` validates the pid is our daemon (`/proc/<pid>/cmdline` contains
  `<repo>/server/src/main.ts` and readable `FLEET_IDE_PORT` matches), sends SIGTERM, waits up to
  5 s (`FLEET_IDE_STOP_TIMEOUT`), then SIGKILL only if still alive, removes the pid file, cleans
  dead/malformed pids, refuses to signal a live stranger, still calls systemctl stop and verifies
  health is down. `status` prints health JSON then `fleet-ide: mode systemd (unit fleet-ide)`,
  `fleet-ide: mode nohup (pid N)`, or `fleet-ide: mode unknown (started outside fleet-ide)`.
  `stop` prints `fleet-ide daemon stopped` or `fleet-ide: daemon is still running on <URL>`.
- **Done test:** 5 launcher tests added (188 -> 193) with temp HOME/state, private ports,
  stubbed curl/systemctl/systemd-run and fake node with TERM trap: both start/stop paths, stale
  pid, failed systemd-run fallback, live stranger refusal and still-running refusal. No live
  daemon or 4780 touched. `npm test` 193/193; typecheck, build, roles, e2e 41, seeded render-check
  pass; independent reviewer safe to merge.

### B15 — Path TOCTOU and permission/steer robustness
- **Status:** done (PR #60, merge `eb58b3f`, iteration 2026-12-20); all three first-slice items landed
- **Why:** File writes/reads re-checked paths then opened by path (`project-files.ts:78-83`,
  `engine-request.ts:103-140`, `engine-writes.ts:79,141-164`); pending steer/permission waiters
  lacked timeout/cleanup and malformed permission options registered waiters before validation
  (`engine-operations.ts:88-100`, `acp.ts:78`, `engine-permissions.ts:33-34`, `tools.ts:38-40`).
- **Scope shipped:**
  1. `validatePermissionOptions` (`tools.ts`) checks options before `engine-request.ts` touches
     tool state or `rt.permissions`. Malformed options get JSON-RPC `-32602 invalid permission
     options: ...`, with no waiter, no `permission.request`/`permission.resolved`, and no
     session attention.
  2. Steer requests are tracked as `AbortController`s in `Runtime.steers` and time out after
     15 s (`Engine` option `steerTimeoutMs` / `FLEET_IDE_STEER_TIMEOUT_MS`). Timeout emits
     `Steer timed out after <N>ms — send it as a new prompt.` and waiters are always removed;
     cancel, turn end, connection exit, close and dispose abort/delete pending steers with no
     stale notice. `AcpConn.request` accepts an abort signal and removes pending entries/timers
     on abort, timeout, response and close.
  3. `util.ts` adds `O_NOFOLLOW` where supported, `ELOOP` refusal (`Symbolic link refused`,
     status 400), and fd-based `fstat`/read helpers. `readProjectFile`, `fs/read_text_file`,
     `performFsWrite` (fd snapshot read, `O_NOFOLLOW`, `O_EXCL` for new files, same dev/ino
     check before snapshot/truncate/write) and snapshot restore use them. A final-component
     symlink swap between check and open is refused without touching the outside target, with
     no snapshot or edit recorded. Parent-directory symlink swaps remain bounded by
     `resolveWithin` checks; process-group kill leaving fx grandchildren is still a separate
     later item.
- **Done test:** `npm test` 202/202 (0 skipped); with nonexistent core/policy binaries 200
  pass + 2 expected parity skips; typecheck, build, roles, e2e 41, seeded render-check pass;
  independent reviewer safe to merge. 9 new tests in `tools.test.ts`, `engine.test.ts` and new
  `file-race.test.ts` cover malformed options (no waiter/events), steer timeout/cancel/close
  cleanup, and symlink-swap refusal.

### B16 — Add missing behavior tests
- **Status:** done (PR #61, merge `dc05ff1`, iteration 2026-12-20); tests only, no production change
- **Why:** `server/src/method.ts` had zero tests; e2e had no Load earlier history/live-tail test;
  `server.test.ts:130-154` lesson test asserted only 200/`{ok:true}`; web `lib` format/search/tools/
  markdown were untested; `product-rules.mjs:428-438` silently skipped `skippedCovered` controls.
- **Scope shipped:** 9 new unit tests (202 -> 211): new `server/test/method.test.ts` (5 tests:
  METHOD_STEPS, 12 kernel rules + conventions, readVaultMemory extraction/caps/fallback/missing
  files/bytes, buildSystemPrompt) and new `server/test/web-lib.test.ts` (4 tests covering
  format/search/tools/markdown through the existing Vite/Oxc toolchain in `web/node_modules`,
  temp dir cleaned, no new dependency). Lesson route test now asserts helper output, argv and
  600-char cap. `product-rules.mjs` A1 fails when `skippedCovered > 0` on either load. E2E gained
  one Load earlier history + live-tail case using test-only `/history-long` and `/history-tail`
  fake-fx commands (e2e 41 -> 43 checks). No production source changed; no bug found.
- **Done test:** Each new test proved to fail on a temporary behavior mutation (method label/rule/
  Now-section/cap/project line, lesson note, maskHome, search lowercase, toolSubtitle `$ `,
  Markdown data-lang, product-rules skippedCovered, e2e loadEarlier merge). `npm test` 211/211
  (0 skipped); 209 pass + 2 parity skips without binaries; typecheck, build, roles, e2e 43,
  seeded render-check pass; independent reviewer safe to merge.

### B17 — Stop background-toast e2e race
- **Status:** done (PR #49, merge `01b29e4`, iteration 2026-12-20)
- **Why:** Known flake: the background finish toast detached while the e2e clicked "Open run"
  (`web/scripts/e2e.mjs:440-442` at the time; failed twice on PR #46). A background tab can
  throttle the Sonner enter transition, leaving the toast outside the viewport, while Sonner's
  default ~4 s lifetime removes it; the old `.last()` locator could also match an older exiting
  toast.
- **Scope shipped:** In `web/scripts/e2e.mjs`, both background-toast checks call
  `bringToFront()`, pick the live front toast with `.first()`, wait for the "Open run" button and
  click it, with no retry loop. In `web/src/ide/appEvents.ts`, both background action toasts
  (approval and finish) use an explicit `duration: 10000` so users can reach "Open run".
- **Done test:** 3 consecutive local `npm run e2e` runs each pass 39 checks (implementer and
  independent test runner); unit tests, typecheck, build, roles, isolated seeded render-check
  pass; CI on PR #49 passes. Timer sleeps elsewhere (`engine.test.ts:606-665`,
  `store.test.ts:211-224`, `e2e.mjs` other waits) remain separate, lower-priority cleanup.

### B18 — Gate/policy spawn off the event loop and smaller temp handling
- **Status:** done (PR #64, iteration 2026-12-20); async bridge calls on runtime paths
- **Scope shipped:** New `server/src/kernel-spawn.ts` runs bridge binaries with async `spawn`,
  a 1 MB stdout cap, and SIGTERM plus SIGKILL cleanup after the existing timeout. `policy.ts`
  and `gate.ts` add `evaluatePermissionAsync` / `evaluateReceiptAsync` with the same 5 s / 8 s
  bounds, canonical input, output parsing, TS-mirror fallback, `source`/`policyHash`/`coreHash`
  labels and private 0700/0600 temp files removed in `finally`. `resolvePermission` and the
  permission POST route await the async policy decision and still return `{ok:true}`;
  `finishTurn`/`finishBrokenTurn` await the async gate evaluation without blocking HTTP or SSE.
  Synchronous `evaluatePermission` / `evaluateReceipt` remain only for the unchanged synchronous
  parity/unit tests; no runtime path calls `spawnSync`. Temp permissions/cleanup stay as in B09;
  no smaller temp format change was needed. No API, UI, copy or settings change.
- **Tests:** New `server/test/bridge-async.test.ts` (211 -> 212) uses slow fake policy/gate
  kernels (`exec sleep 12`) while HTTP `/api/health`, `/api/state`, SSE `hello` and a live
  `session.created` frame complete promptly; both timeouts fall back to `source:"ts"` near 5 s
  and 8 s and temp files are cleaned. Parity tests unchanged. Existing engine tests only gained
  `await` on `resolvePermission`.
- **Done test:** `npm test` 212/212; typecheck, build, roles pass; e2e 43 checks; seeded
  render-check PASSED; design check 2 baseline findings; label check 2/2; independent reviewer
  safe to merge. Full evidence in `ITERATION_LOG.md`. Next ready item: B19.

## Polish and documentation

### B19 — Fix stale docs contradictions
- **Status:** done (PR #65, iteration 2026-12-20); docs and README only
- **Why:** `docs/rattle-backend-plan.md:246-251,255-256` said the gate is the only Rattle runtime
  decision and policy waits, contradicting the shipped policy slice (`:163-166`,
  `core/rattle/README.md:23-39`); `:108` proposed JSONL ops while shipped protocol is
  permission-only tab/line. ADR 0007 `:51-62` listed paging/splits as deferred though shipped in
  v0.3.0. README table omitted policy kernel and engine split before the B02 rewrite.
- **Scope shipped:** Corrected current-state docs without rewriting history. Rattle plan now
  marks gate + `fleet-policy` v1 permission slice adopted 2026-12-20, records the shipped
  permission-only `argv[1]` tab/line protocol (not JSONL), the binary-present rollout (no
  opt-in flag), async runtime bridges via `server/src/kernel-spawn.ts` (5 s/8 s timeouts, B18)
  and B09 private temp handling; section 9 contradicts no longer and keeps a dated history note.
  ADR 0007/0008 gained `Updated (2026-12-20)` notes for shipped paging, cross-run search,
  React.lazy bundle splitting and large-module/engine splits while keeping original deferred
  text; tail-scan restart recovery still waits. ADR 0009 status/consequences now include policy
  v1 and async runtime. `core/rattle/README.md` callers use async runtime functions; README
  project map added `kernel-spawn.ts`, async bridge rows/wording, and already had engine split,
  policy kernel and CI count 210 pass + 2 skipped of 212 (old 166 note fixed earlier in B02/B18).
- **Done test:** Independent docs link check 0 broken (40 markdown files, 40 local links plus
  1 anchor; test runner 39 files/37 links); independent reviewer read changed docs against code,
  found four detail mismatches (server.ts 318 lines, B09/B18 attribution, parity/unit wording,
  ADR 0009 consequence wording), all fixed in `52f6fa4` and rechecked safe to merge. Docs-only
  diff; `npm test` 212/212, typecheck/build/roles pass, e2e 43 checks, seeded render-check
  PASSED, design check 2 baseline findings. Next ready item: B20.
 
### B20 — GitHub hygiene polish
- **Status:** done (PR #66, iteration 2026-12-20); owner step remains for custom social preview
- **Why:** B02 set the description, homepage and topics and committed
  `docs/images/social-preview.png`, but the custom social preview is not applied in GitHub
  settings yet, the wiki record was stale, and the PR template
  (`.github/pull_request_template.md:1-14`) and issue-template config were thin.
- **Scope shipped:** Expanded `.github/pull_request_template.md` to What and why, Task, checks
  (`npm test`, `typecheck`, `build`, `roles`, `e2e`, seeded render-check, `design:check` baseline
  2, docs/changelog, screenshots if UI, `.factory/` records) and Could not run. Replaced Markdown
  issue templates with GitHub issue forms `bug_report.yml` (steps, expected, actual, version, OS,
  logs) and `feature_request.yml`, plus `config.yml` with `blank_issues_enabled: true` and
  contact links to `SECURITY.md` and `CONTRIBUTING.md`. Added one short reporting/PR section to
  `CONTRIBUTING.md`. Checked repository state: `has_wiki: false` (already off per owner decision)
  and `usesCustomOpenGraphImage: false` (custom preview not applied; upload is an owner step in
  GitHub settings and was not attempted). `CHANGELOG.md` not changed because no behavior or
  user-visible text changed. No README, `docs/images`, screenshots or product code changed.
- **Done test:** PR template lists full checks matching `package.json` and CI; issue YAML parses
  and passes field schema validation; CI green. `npm test` 212/212, typecheck/build/roles pass,
  e2e 43 checks, seeded render-check PASSED, `design:check` at baseline 2 findings; independent
  reviewer found one YAML quoting must-fix, fixed and rechecked safe to merge. Custom social
  preview remains an owner upload step because no tool can set it.

### B21 — Structural cleanup after features
- **Status:** done (slices 1-7 done PR #67, PR #68, PR #69, PR #70 placement review with Option 1 closure, PR #71 engine context types, PR #72 web layering, PR #73 `App.tsx` prop object, and slice 8 ProofDetail Option 2 PR #102, merge `75a7571702fc93198deb2d09c44ba396f6c1d985`, iteration 2026-12-20; all B21 scope complete)
- **Why:** `server.ts` had 318 lines with inline routes >300-line rule (now 270 after slice 1);
  `tools.ts` imports `shell.ts` mid-file (`:82`) and mixes concerns; tool-input parsing was
  duplicated (`diff.ts:103-126` vs `web/src/lib/tools.ts:3-29`, shared in slice 2) and search
  snippet heuristics were duplicated (`web/src/lib/search.ts` vs `run-search.ts`, shared in
  slice 3); engine context types redeclared across 12 modules; layer blur between `ide/` and
  `components/fleet/`; `App.tsx` 53-field prop object.
- **Scope shipped (slice 1):** Moved the three project read routes
  (`GET /api/projects/:id/files`, `/file`, `/search`) from `server/src/server.ts` into
  `server/src/routes/projects.ts` (80 lines) with one entry function
  `createProjectRoutes({ store })`; `server.ts` is 270 lines. No router dependency, framework,
  route change, status/header/JSON change, engine protocol/event change or web change. Route
  matcher set/order unchanged; 20/20 base-vs-branch responses matched across success, refusal and
  not-found cases. Docs line counts updated in README, `.factory/ARCHITECTURE.md`,
  `docs/rattle-backend-plan.md` and ADR 0007's current note; `docs/ARCHITECTURE.md` does not
  exist. No new cycles.
- **Scope shipped (slice 2):** New neutral `shared/tool-input.ts` (19 lines) with the common
  path/command key lists, first-string key lookup with caller empty-string policy and array
  `String()` join. `server/src/diff.ts` (207 lines) and `web/src/lib/tools.ts` (68 lines) keep
  their real policy wrappers: server skips empty strings, accepts raw command strings, supports
  `input`/`argv`/`commands`, rejects arrays and returns `null` for missing paths; web returns the
  first string including empty, has no raw-string command/`input`/`argv`/`commands`, treats array
  objects as records and returns `""` for missing paths. No tool name/argument/default/error text,
  dependency or behavior change. No shared module existed before; server and web do not import
  each other, so only the identical lookup/join moved to the neutral module. A wider shared layer
  or different shared home needs an owner decision. Tests 212 -> 214 pin both sides and all
  documented differences; 33 cases x 4 functions = 132 base-vs-branch comparisons matched.
- **Scope shipped (slice 3):** New neutral `shared/search-text.ts` (13 lines) with the common
  whitespace flatten and lowercase 48-lead / 150-wide snippet window. `web/src/lib/search.ts`
  (36 lines) keeps `String(text || "")`, transcript ordering/kinds, 120 result limit and no
  per-event clip. `server/src/run-search.ts` (292 lines) keeps query validation and error text
  (200-char limit, `Bad search query`, `Search query is too long`), 24k per-event clip and
  `truncated` flag, title/newest-first ordering, budgets, tool/proof text and B05 plain-proof
  display snippets. No change to search results, ranking, limits, error text, API shape,
  dependency, UI or dependencies. The neutral `shared/` folder from slice 2 was used; server and
  web still do not import each other, so only the identical snippet logic moved and a wider
  shared layer still needs an owner decision. Tests 214 -> 215 pin both callers on empty query,
  whitespace, case, punctuation, unicode, long input, malformed/missing fields, limits and order;
  36 web + 39 server = 75 base-vs-branch comparisons matched.
- **Scope shipped (slice 4 — placement review, no move):** Mapped the tool and shell code against
  the module rules in ARCHITECTURE.md and CODING_STANDARDS.md. `web/src/lib/tools.ts` (68 lines)
  is used by `web/src/lib/search.ts`, `web/src/ide/ChatHeader.tsx`,
  `web/src/ide/PermissionCard.tsx` and `web/src/components/fleet/FleetParts.tsx` for tool
  path/cwd/command/output/input/subtitle text. `shell/fleet_ide_window.py` is the GTK/WebKit
  window launcher (Entry/launcher in ARCHITECTURE); `server/src/shell-*.ts` (~995 lines) is the
  pure shell-command classifier in Proof/policy, with `shell.ts` re-exporting `isCheckCommand`
  and `isMutatingCommand` from `shell-verdict.ts` and imported mid-file by
  `server/src/tools.ts`. No documented layer rule places them in a different layer; moving them
  would increase cross-layer imports or mix launcher, server and Rattle layers. Per the bounded
  task, no file moved and no code changed; placement is left for an owner decision. Base-vs-branch
  check: 0 changed files under `server/`, `web/src/` or `shared/`; 153 helper comparisons across
  `web/src/lib/tools.ts` and server shell/tools helpers matched.
- **Scope shipped (slice 5 — engine context types):** Defined the server-side engine context
  field set once in `server/src/engine-types.ts` (215 lines) as `EngineContext`, with
  `EngineHost`, `EngineEmit`, the 12 `*Ctx` aliases across 11 engine modules and the `engineState`
  parameter view as documented `Pick`/explicit-field aliases; `EngineStateCtx` holds `fxVersion`/`fxReady`, and
  `LifecycleCtx` keeps its narrower `finishBrokenTurn` status `"idle" | "error"`. All 12 local
  Ctx copies plus `EngineHost` (`engine-context.ts:26`) and `EngineEmit` (`engine-recovery.ts:8`)
  were deleted and their modules now import the single definition; inline `{ emit }` and
  `{ store, isDisposed, emit }` helper views became `Pick`s. `EngineHost.onConnExit` narrows
  `conn` from `any` to `AcpConn`; all callers already pass `AcpConn`. Type-only change: no runtime,
  API, dependency, UI or shared-module change; `shared/tool-input.ts` and `shared/search-text.ts`
  are unchanged. Server lines 7,042 -> 7,018 (51 files); `engine.ts` 299 + 17 `engine-*.ts`
  2,140 lines (2,439 total); `engine-context.ts` 199 -> 175 lines.
- **Slice 4 placement decision (closed — Option 1):** keep current placement; the orchestrator
  chose Option 1 because no documented architecture rule demands a move and Option 2 would add
  cross-layer imports for no behaviour gain. The mid-file `shell.ts` import in
  `server/src/tools.ts` and the 3-line `shell.ts` barrel stay unchanged.
- **Scope shipped (slice 6 — `ide/` vs `components/fleet/` layering):** Mapped every import edge
  between the two folders, including dynamic imports. Base `7f88d4f` had **7 edges**:
  `components/fleet/` -> `ide/` **4** — `FleetParts.tsx:13`, `FleetThread.tsx:13`, `TurnProof.tsx:4`
  import `CrownMark`/`VerdictStamp` from `@/ide/Marks`, and `TurnProof.tsx:5` lazy-imports
  `@/ide/ProofDetail`; `ide/` -> `components/fleet/` **3** — `Transcript.tsx:1` imports
  `FleetThread`, `PermissionCard.tsx:6` and `RunChanges.tsx:6` import `DiffView`. ARCHITECTURE.md
  documented the both-way crossing as structural debt, and CODING_STANDARDS.md names `src/ide/`
  as the screen layer and `src/components/` as house primitives, so the direction did not match a
  one-way screen-to-component layering. Smallest real fix: moved the shared visual primitive
  `web/src/ide/Marks.tsx` to `web/src/components/Marks.tsx` (byte-identical, 76 lines; exports
  `CrownMark`, `VerdictStamp` unchanged), updated all 9 consumers to import `@/components/Marks`
  and registered `Marks` in `web/scripts/role-coverage.mjs`. No runtime, API, dependency, visual
  or UI change. After the fix, **4 edges** remain between the folders: 3 `ide/` ->
  `components/fleet/` (allowed screen-to-component direction) and 1 reverse lazy edge
  `components/fleet/TurnProof.tsx:5` -> `@/ide/ProofDetail`. `Marks` now has 6 `ide/` consumers and
  3 `components/fleet/` consumers.
- **Slice 6 follow-up options (ProofDetail reverse edge, not done here):** moving
  `web/src/ide/ProofDetail.tsx` out of `ide/` removes the last reverse edge, but it is the only
  screen file that credits Cult UI `Expandable`, so moving it without a role-tooling change makes
  `npm run roles` fail (verified in a scratch test), and inverting it needs a prop/context API
  change. Options:
  1. **Move ProofDetail to the component layer and update role tooling:** move
     `ide/ProofDetail.tsx` to `components/fleet/ProofDetail.tsx`, update `ChatHeader`/`TurnProof`
     imports, and teach `web/scripts/role-coverage.mjs` / `ROLE-COVERAGE.md` to credit library
     parts rendered by component files. Tradeoff: moves a screen sheet and changes the dev role
     scan.
  2. **Keep ProofDetail in `ide/` and invert the dependency:** pass a proof-sheet renderer from
     `ide/Transcript` through `FleetThread` into `FleetCtx`/`TurnProof` (or as a prop). Tradeoff:
     changes public component props/context across several files and needs API/review updates.
- **Scope shipped (slice 7 — `App.tsx` 53-field prop object):** Inventoried all 53 fields of
  `AppScreenProps` at base `e311ed6`: 21 local state/setters, 22 hook outputs, 10 derived values,
  0 constants. Preference analysis: (a) no field group is always used together by every
  consuming child; (b) applies to `useAppTheme()`, which returns typed
  `AppTheme = { themeMode, setThemeMode, theme }` and which `App.tsx` only unpacked to pass
  straight down. `App.tsx` now keeps `const appTheme = useAppTheme();` and passes
  `appTheme={appTheme}` to `AppScreen`; `AppScreenProps` replaces `themeMode`, `theme` and
  `setThemeMode` with `appTheme: AppTheme`, then unpacks the bundle locally so `AppDialogs` and
  `Toaster` keep their exact props. No behavior, visual, API, dependency, state library, store or
  context change; no type widened or loosened. Prop counts: `AppScreenProps` **53 -> 51**;
  `AppScreen` passthrough in `App.tsx` **53 -> 51**; all 10 leaf children unchanged
  (`AppDialogs` 29, `Sidebar` 13, `TopBar` 12, `ChatHeader` 5, `RightRail` 4, `StartPlate` 3,
  `Transcript` 7, `PermissionCard` 4, `Composer` 14 from `ComposerProps`). Lines: `App.tsx`
  302 -> 300, `AppScreen.tsx` 272 -> 269; web `src/` 10,909 -> 10,904.
- **Slice 7 inventory (base `e311ed6`; child consumers are the leaf children `AppScreen` renders):**

  | # | Prop | Consumer(s) via `AppScreen` | Origin |
  | --- | --- | --- | --- |
  | 1 | `state` | Sidebar, TopBar, ChatHeader, RightRail, StartPlate, AppDialogs | Local state (`useState<AppState \| null>`; `/api/state`, SSE, open, lifecycle) |
  | 2 | `disconnected` | Sidebar, TopBar | Local state (`useState(false)`; `subscribeAppEvents` setDisconnected) |
  | 3 | `activeSessionId` | Sidebar, TopBar | Local state (`useState<string \| null>`; open, events, lifecycle) |
  | 4 | `activeProjectId` | Sidebar, TopBar, AppDialogs | Derived (`activeSession?.projectId \|\| fallbackProjectId`; `fallbackProjectId` local state) |
  | 5 | `activeSession` | ChatHeader (`session`), AppDialogs, active branch | Derived (`state.sessions.find(id === activeSessionId)`) |
  | 6 | `activeProject` | ChatHeader (`project`) | Derived (`state.projects.find(id === activeProjectId)`) |
  | 7 | `transcript` | ChatHeader, Transcript, RightRail, AppDialogs | Local state (`useState(emptyTranscript)`; open, load, events, actions) |
  | 8 | `hasEarlier` | Transcript | Hook (`useSessionOpen`) |
  | 9 | `loadingEarlier` | Transcript | Hook (`useSessionOpen`) |
  | 10 | `onLoadEarlier` | Transcript | Derived wrapper `() => void loadEarlier()` (hook `useSessionOpen`) |
  | 11 | `perm` | PermissionCard (`req`) | Derived (`activePermission(transcript)`) |
  | 12 | `busyPerm` | PermissionCard (`busy`) | Local state (set in `useRunActions.handlePermission`) |
  | 13 | `draft` | Composer (`value`) | Local state (`useState("")`; open, events, composer, actions) |
  | 14 | `draftImages` | Composer (`images`) | Local state (`useState([])`; open, lifecycle, composer, actions) |
  | 15 | `busySend` | Composer (`busy`) | Local state (set in `useRunActions.sendText`) |
  | 16 | `modelLabel` | Composer (`modelHint`) | Derived `useMemo(modelLabelFor(transcript.configOptions, activeSession))` |
  | 17 | `composerCommands` | Composer (`commands`) | Derived `useMemo(composerCommandsFor(transcript.commands))` |
  | 18 | `themeMode` | AppDialogs SettingsDialog (`themeMode`) | Hook `useAppTheme` (now inside `appTheme`) |
  | 19 | `theme` | Toaster (`theme`) | Hook `useAppTheme` resolved theme (now inside `appTheme`) |
  | 20 | `paletteOpen` | AppDialogs PaletteDialog | Local state (`useState(false)`; keyboard Cmd/Ctrl+K toggles) |
  | 21 | `workspaceOpen` | AppDialogs WorkspaceDialog | Local state (`useState(false)`; palette, lifecycle setters) |
  | 22 | `newRunOpen` | AppDialogs NewRunDialog | Local state (`useState(false)`; palette, lifecycle setters) |
  | 23 | `settingsOpen` | AppDialogs SettingsDialog | Local state (`useState(false)`; palette, actions setters) |
  | 24 | `retroOpen` | AppDialogs RetroDialog | Local state (`useState(false)`; palette, settings setters) |
  | 25 | `manageSession` | AppDialogs RunManageDialog (`session`) | Derived (`state.sessions.find(id === manageSessionId)`) |
  | 26 | `manageProject` | AppDialogs RunManageDialog (`project`) | Derived (`state.projects.find(id === manageSession.projectId)`) |
  | 27 | `commands` | AppDialogs PaletteDialog | Derived `useMemo(buildPaletteCommands(...))` |
  | 28 | `setPaletteOpen` | Sidebar, TopBar, Composer (`onOpenPalette`), AppDialogs PaletteDialog | Local state setter |
  | 29 | `setWorkspaceOpen` | Sidebar, TopBar (`onOpenWorkspaces`), AppDialogs WorkspaceDialog | Local state setter |
  | 30 | `setNewRunOpen` | Sidebar, TopBar (`onNewRun`), AppDialogs NewRunDialog | Local state setter |
  | 31 | `setSettingsOpen` | Sidebar, TopBar (`onOpenSettings`), AppDialogs SettingsDialog | Local state setter (also closes Settings when opening Retro) |
  | 32 | `setRetroOpen` | Sidebar, TopBar (`onOpenRetro`), AppDialogs SettingsDialog, RetroDialog | Local state setter |
  | 33 | `setManageSessionId` | Sidebar, TopBar (`onManageSession`), AppDialogs RunManageDialog | Local state setter |
  | 34 | `setDraft` | Composer (`onChange`) | Local state setter |
  | 35 | `setDraftImages` | Composer (`onAddImages`, `onRemoveImage`) | Local state setter |
  | 36 | `openSessionUi` | Sidebar, TopBar, ChatHeader (`onOpenSession`) | Hook `useSessionOpen` (also palette and events in `App`) |
  | 37 | `handleSelectProject` | Sidebar, TopBar (`onSelectProject`), AppDialogs WorkspaceDialog | Hook `useSessionLifecycle` (also palette in `App`) |
  | 38 | `handlePickFolder` | StartPlate (`onPickFolder`), AppDialogs WorkspaceDialog | Hook `useSessionLifecycle` |
  | 39 | `handleNewSession` | AppDialogs NewRunDialog (`onStart`) | Hook `useSessionLifecycle` |
  | 40 | `handleRemoveProject` | AppDialogs WorkspaceDialog | Hook `useSessionLifecycle` |
  | 41 | `handleRenameSession` | AppDialogs RunManageDialog (`onRename`) | Hook `useSessionLifecycle` (also `useRunActions` dependency) |
  | 42 | `handleRemoveSession` | AppDialogs RunManageDialog (`onRemove`) | Hook `useSessionLifecycle` |
  | 43 | `handleOpenProject` | StartPlate (`onOpenProject`) | Hook `useSessionLifecycle` |
  | 44 | `handleStop` | Transcript (`onStop`), Composer (`onStop`) | Hook `useRunActions` (also palette in `App`) |
  | 45 | `sendText` | Transcript (`onSendText`, `onSuggestion`) | Hook `useRunActions` |
  | 46 | `handlePermission` | PermissionCard (`onDecide`) | Hook `useRunActions` |
  | 47 | `handleSend` | Composer (`onSend`) | Hook `useRunActions` |
  | 48 | `handleComposerCommand` | Composer (`onCommand`) | Hook `useRunActions` |
  | 49 | `handleCompact` | RightRail (`onCompact`) | Hook `useRunActions` (also palette in `App`) |
  | 50 | `handleSetConfig` | AppDialogs SettingsDialog (`onSetConfig`) | Hook `useRunActions` (also palette in `App`) |
  | 51 | `handleRetro` | AppDialogs RetroDialog (`onSubmit`) | Hook `useRunActions` |
  | 52 | `insertSkill` | AppDialogs SettingsDialog (`onInsertSkill`) | Hook `useRunActions` (also palette in `App`) |
  | 53 | `setThemeMode` | AppDialogs SettingsDialog (`onThemeMode`) | Hook `useAppTheme` (now inside `appTheme`) |

- **State-view rule (explicit after slice 7):** keep `AppScreen` on one flat typed prop object; group
  only a field set that an existing typed hook returns as one bundle and `App.tsx` only forwards
  (today `appTheme: AppTheme` from `useAppTheme`). Do not add a global store, catch-all context or
  catch-all prop object, and do not change leaf child props. Recorded in ARCHITECTURE.md.
- **Scope shipped (slice 8 — ProofDetail Option 2):** Kept `web/src/ide/ProofDetail.tsx` in the
  screen layer and inverted the last reverse edge. `TurnProof.tsx` now exports required
  `ProofRenderer`/`ProofRendererProps` and takes `renderProof` as a required prop; `FleetThread`
  requires `renderProof: ProofRenderer` and passes it through `FleetCtx` (null default with a clear
  missing-context error, no blank fallback) into `PartProof`/`TurnProof`. `Transcript.tsx` keeps
  the lazy `./ProofDetail` import and passes the lazy component as `renderProof`. No visual, opening, closing or
  accessibility change; `ChatHeader` unchanged. Fleet -> ide import edges went 1 -> 0; 3
  `ide/` -> `components/fleet/` edges remain. New `server/test/web-layering.test.ts` guards zero
  fleet -> ide imports and checks with `tsc` that missing `renderProof` fails with a `FleetThreadProps`
  error while a supplied renderer passes. `web/scripts/e2e.mjs` proof sheet check now explicitly
  asserts Checks and Edits headings, Raw receipt and Escape close. `npm run roles` still credits
  Cult UI `Expandable` in `ProofDetail`.
- **Remaining slice:** none in the core B21 scope (slices 1-7 done; ProofDetail Option 2 implemented
  in PR #102, merge `75a7571702fc93198deb2d09c44ba396f6c1d985`). No follow-up options remain.
- **Option 2 checks and revert proofs:** before/after fleet -> ide import edges 1 -> 0 (main
  `ded244e` had `TurnProof.tsx:5` lazy `@/ide/ProofDetail`; branch has zero; 3 ide -> fleet edges
  remain). `server/test/web-layering.test.ts` 2/2; revert proofs failed: reintroduced fleet -> ide
  import (found 1), optional `renderProof` (type error and type fixture), `renderProof={() => null}`
  (e2e proof dialog did not open). `npm test` 267/267 with proved binaries (265 pass + 2 skipped in
  CI), typecheck, build, roles (`role-coverage: ok`, Cult UI `Expandable` credited in
  `src/ide/ProofDetail.tsx`), e2e 62/62 with strengthened proof sheet check, seeded render-check
  PASSED on free port 41495, design baseline 2, web audit 0, links 39 files/40 local links/0
  broken. Main-vs-branch opened proof sheet screenshots at 1440x900 and 390x844 light/dark were
  byte-identical (4/4). Live daemon untouched (v0.1.1).
- **Done test:** `npm test` 215/215, typecheck, build, roles, e2e 43 checks, seeded render-check
  PASSED, `design:check` 2 baseline findings; line counts and ARCHITECTURE.md updated; no new
  cycles. Slice 1 verified with route parity; slices 2 and 3 verified with parser/search parity and
  independent case-by-case review; slice 4 verified with the import map, 0 source-file changes and
  153 base-vs-branch helper comparisons; slice 5 verified with a base-vs-branch type-equality
  fixture across all 14 old type declarations plus the `engineState` view and independent
  field-by-field review; slice 6 verified with base-vs-branch import/export parity (7 -> 4 edges,
  identical `Marks` bytes/exports, no old import paths) and independent reviewer check; slice 7
  verified with base-vs-branch prop/export parity (`AppScreenProps` 53 -> 51, all 98 web module
  export sets and all 10 leaf prop sets unchanged, hook bundle passed once) and independent
  reviewer check.

### B22 — Unimplemented ACP/feature honesty
- **Status:** done (PR #100, merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`, iteration 2026-12-20)
- **Why:** Only 3 inbound ACP methods (`server/src/engine-request.ts:221`); unknown
  `session/update` silently dropped (`engine-notifications.ts:81-82`); delegate count was a label
  heuristic (`web/src/ide/RightRail.tsx:180-205`); Fleet coordinator was planned only
  (`GLOSSARY.md:20-25`).
- **Scope shipped:** D-05 applied. No coordinator built; runs stay solo. Removed the right-rail
  delegate heuristic/count and its `Skills and delegates` label; the section is `Skills` and the
  paragraph reads "Solo run. Stolos runs one agent per run and does not create subagents."
  `GLOSSARY.md` now has `Solo run` and `ACP support` entries (planned Fleet coordinator and
  Delegate entries removed); README limits state solo runs and the same ACP support text:
  "Stolos implements three inbound ACP methods: `session/request_permission`, `fs/read_text_file`
  and `fs/write_text_file`. Other inbound requests get a method-not-implemented error. Unknown
  `session/update` variants show one visible notice per variant in a run episode, naming the
  variant, instead of being dropped silently." D-06 applied. Inbound ACP stays at those 3 methods
  (`engine-request.ts` unchanged). Unknown `session/update` variants emit one visible `warn`
  notice per variant per runtime episode via the existing notice/event-log path:
  `Unknown ACP session/update variant "<name>" was ignored.` (`oneLine`-bounded to 120 chars,
  missing becomes `(missing)`). Known variants are unchanged. New runtime/session resets dedupe.
  No other behavior change; PR #54 UI/Day Press/Night Press kept.
- **Done test:** New `server/test/acp-honesty.test.ts` (3 tests) proves an unknown variant produces
  one live and persisted notice naming it while a known `agent_message_chunk` produces none and
  still reaches the transcript; repeated unknown updates in one runtime episode do not add
  notices while a fresh session shows them again; right-rail source has no delegate count and
  states solo runs. `server/test/docs-claims.test.ts` pins README/GLOSSARY solo runs plus the
  3 methods and notice sentence with no coordinator claim, and right-rail copy/no delegate label.
  `web/scripts/e2e.mjs` 62 checks adds rendered right-rail solo copy, no `Delegates:`, no
  `Skills and delegates`, and present `Skills` section. Revert proofs failed: silent unknown
  return (`actual: 0, expected: 2`), dedupe removal (`actual: 4, expected: 2`), shared-set across
  runtimes (`actual: 0, expected: 2`), old right-rail copy (acp-honesty + docs-claims), reverted
  README ACP sentence (docs-claims). `npm test` 265/265 with proved binaries (263 pass + 2 skipped
  in CI), typecheck, build, roles, e2e 62/62, seeded render-check PASSED on free port 35633,
  design baseline 2, web audit 0, links 39 files/40 local links/0 broken, `git diff --check` clean.

### B23 — Design guardrails for the factory
- **Status:** done (PR #62, iteration 2026-12-20); docs and dev tooling, no redesign
- **Why:** The owner asked the factory to work from top design skills and current free UI
  libraries, with taste around Google Antigravity, Claude Desktop and OpenCode Desktop
  (`stolos-design-taste.md`, 2026-12-20). Stolos had no design context file or standing design
  check, and the B12 policy label was not rendered at 390 px in a seeded run.
- **Scope shipped:** New `docs/DESIGN.md` (product/audience, measured Day Press and Night Press
  tokens from `web/src/tokens.css`, 4 px spacing, 1.5 px Lucide stroke, motion values plus
  reduced-motion fallbacks including the `TextShimmer` live-state exception, colour only for
  state/proof, monospace only for paths/commands/models/counts/proof stamps, five taste rules,
  reference-tool caution, Impeccable baseline). New `docs/adr/0012-design-tooling.md` (Impeccable
  Apache-2.0, observed v4.13.16 / brief v4.13.0, 63 rules, no LLM; Hallmark sloplint MIT v2.0.0;
  unslop CC BY 4.0; Vercel web-design-guidelines MIT; one primitive base/icon/motion library;
  deliberately not adopted art-direction and landing-motion skills; offline fallback). New
  dev-only `web/scripts/design-check.mjs` (`npm run design:check`, not in CI, exit 0 on findings,
  exit 1 on tool/parse failure): baseline **2 findings**, both `overused-font` warnings on Geist
  (`web/src/index.css:9`) and Geist Mono (`:12`). Design duty added to
  `.factory/QUALITY_STANDARDS.md` (390/1440 light/dark critique, hover/press/focus, contrast
  unchanged, render-check green, no new primitive/component library without owner decision).
  B12 policy label verified in a seeded `/fs-write` run with permission approval; at 390 px it
  wrapped the meta row (42 px), so `ChatHeader.tsx` hides provider, context % and skills count on
  `max-sm` only when a policy label is present (desktop and no-policy phone layout unchanged).
  New `web/scripts/policy-label-check.mjs` (`npm run design:label-check`) asserts 390 light/dark:
  label `Policy: Rattle core · cfdb2eed`, 159x16, one 24 px meta row, no truncation/overflow,
  screenshots in ignored `web/.shots/`. README docs table links DESIGN.md; AGENTS ADR range to
  0012. Committed screenshots unchanged.
- **Done test:** Docs local link check 31 (implementer check 37 across docs) links, 0 broken;
  `npm run design:check` 2 findings at baseline; `npm run design:label-check` 2/2 pass;
  `npm test` 211/211; typecheck, build, roles pass; e2e 43 checks; seeded render-check PASSED
  (product). Reviewer found one doc must-fix (`TextShimmer` looping/gradient exception missing),
  fixed in DESIGN.md and rechecked safe to merge.

### B24 — Migrate remaining Radix primitives to Base UI
- **Status:** done (PR #63, iteration 2026-12-20); one direct primitive base (Base UI)
- **Why:** One primitive base rule: `web/package.json` still had three Radix packages while
  `@base-ui/react` is already a dependency and the shadcn default.
- **Scope shipped:** Collapsible wrapper uses Base UI `Root`/`Trigger`/`Panel`; Dialog wrapper
  uses Base UI `Root`/`Trigger`/`Portal`/`Backdrop`/`Popup`/`Title`/`Description`/`Close`,
  keeping exports, `DialogProps`, markup/classes (including title/description defaults) and
  single-boolean `onOpenChange`. `reasoning.tsx` uses a local `useControllableState` modeled on
  Base UI's controlled-state contract; `task.tsx`/`tool.tsx` chevrons key off Base UI
  `data-panel-open`. Removed the three direct Radix packages from `web/package.json` and lockfile;
  remaining Radix packages in the lock are transitive via `@assistant-ui/react` (`radix-ui`),
  `cmdk` and `vaul`. Removed the Radix guard regex from `web/scripts/role-coverage.mjs`; Base UI
  guard stays. ADR 0012 records one base dated 2026-12-20 and the removed packages.
- **Done test:** `grep -rn "@radix-ui" web/src server web/scripts` empty; 211/211 tests,
  typecheck, build, roles, e2e 43 checks, seeded render-check passed; committed `docs/images`
  unchanged; comparison render-check 3/4 page screenshots byte-identical and one differed only in
  the elapsed-time pill (52s vs 53s, 49 px); design check 2 findings at baseline; label check 2/2;
  manual 390/1440 mouse/Enter/Space/Escape/outside checks of all 6 dialogs and Tool/Reasoning/Task
  collapsibles passed. Full evidence in `ITERATION_LOG.md`. Next ready item: B18.

## Audit wave 2026-12-20 (B25-B36, highest value first)

Full evidence, baseline numbers, reproductions and below-cap findings are in
`.factory/AUDIT-2026-12-20.md`. Each item below is a separate future iteration; do not mix more
than one item in a PR. No owner decision blocks these items unless named in the item.

### B25 — State load and save failures must not lose saved workspaces
- **Status:** done (PR #75, iteration 2026-12-20)
- **Severity:** high
- **Why:** `Store.load()` treats any `state.json` read error as empty state
  (`server/src/store.ts:34-41`); the next save overwrites the valid file. `saveNow()` logs a failed
  save and leaves no retry (`store.ts:66-79`). Proven by chmod-000 state load + blocked-tmp save
  probes in AUDIT.
- **Smallest fix:** only `ENOENT` means empty; rethrow other read errors so startup fails visibly
  and the file stays untouched. Keep a dirty flag and schedule a bounded retry after a failed save;
  clear it only after a successful rename. No format/schema change.
- **Acceptance criteria:** unreadable existing state aborts load with bytes/mode unchanged; missing
  state still starts empty; blocked-then-unblocked save persists without another mutation.
- **Scope shipped (PR #75, 2026-12-20):** `Store.load()` only treats `ENOENT` as empty and rethrows
  other read errors, so startup fails loudly and the existing file stays untouched.
  `Store.saveNow()` keeps a dirty flag cleared only after a successful write+rename and retries a
  failed save with bounded backoff (120 ms doubling to 2000 ms cap, unref timer). 3 new tests
  (215 -> 218); README, AGENTS and CODING_STANDARDS store-safety/count text updated. No schema,
  API or UI change; PR #54 UI untouched. Full evidence in `ITERATION_LOG.md`.
- **Done test:** `node --test server/test/store.test.ts` 19/19; `npm test` 218/218 local (216 pass
  + 2 skipped without Rattle binaries); reverting the load fix fails the unreadable-state test;
  removing the retry fails the blocked-tmp test; full baseline checks in `ITERATION_LOG.md`.

### B26 — Daemon shutdown must wait for or kill the fx child
- **Status:** done (PR #76, iteration 2026-12-20)
- **Severity:** high
- **Why:** `shutdown()`/`dispose()` do not await child close and exit before the unref'd 1500 ms
  SIGKILL timer (`server/src/main.ts:19-33`, `engine-lifecycle.ts:126-132`, `acp.ts:169-192`).
  Probe with a SIGTERM-ignoring fake fx: daemon exits in 6 ms, fx child alive +1.8 s later.
  `probeFxVersion()` also sends only SIGTERM (`engine-fx.ts:25-50`).
- **Smallest fix:** make shutdown/dispose await child exit with a bounded grace, then SIGKILL before
  process exit; keep the kill timer referenced during shutdown; use the same bounded cleanup in
  `probeFxVersion`.
- **Acceptance criteria:** after daemon SIGTERM/SIGINT with a stubborn fx, no fx child survives;
  normal stop remains prompt; no events after dispose.
- **Scope shipped (PR #76, 2026-12-20):** `AcpConn.close()` returns an idempotent Promise that
  resolves on child exit/error, sends SIGTERM, and keeps the 1500 ms SIGKILL timer referenced and
  clears it on exit/error. `dispose()`/`Engine.dispose()` are async and await all closed
  connections with existing cleanup/save/no-events behavior preserved. `main.ts` shutdown awaits
  `engine.dispose()` before server close or exit; the old early 1200 ms timer is removed, with a
  1000 ms post-dispose fallback for lingering server connections. `probeFxVersion()` sends
  SIGTERM at 2500 ms then referenced SIGKILL after 1500 ms and clears both timers on close/error.
  4 new shutdown/probe tests in `server/test/daemon-shutdown.test.ts` (218 -> 222 tests, 29 test
  files); README/AGENTS/CODING_STANDARDS text and counts updated. No schema/API/UI change; PR #54
  UI untouched. Full evidence in `ITERATION_LOG.md`.
- **Done test:** focused `node --test server/test/daemon-shutdown.test.ts` 4/4; stubborn child
  gone after daemon SIGTERM and normal stop < 1200 ms; probe child gone within timeout + grace;
  normal probe still reports `0.0.21-fake`; full baseline checks in `ITERATION_LOG.md`.

### B27 — Approval resolution must survive close, cancel or reconnect during slow policy
- **Status:** done (PR #77, iteration 2026-12-20)
- **Severity:** high/medium
- **Why:** `resolvePermission` deletes the waiter before awaiting policy and later uses `rt.conn`
  (`server/src/engine-permissions.ts:13-16,28,32,50`). Slow policy + closeRuntime gave HTTP 500,
  `permission.resolved count: 0`, and an unresolved `permission.request` (AUDIT).
- **Smallest fix:** keep a resolving waiter visible until settled; capture the original connection
  and only respond if it is still current and the turn is active; otherwise emit exactly one
  cancelled `permission.resolved` and do not write; use one settle guard.
- **Acceptance criteria:** close/cancel/connection exit/reconnect during slow policy returns no
  TypeError/500, writes no file, emits one `permission.resolved`, leaves no open request.
- **Done test:** slow-policy unit/route tests cover close, cancel, connection exit and reconnect;
  full baseline stays green.
- **Scope shipped (PR #77, 2026-12-20):** `engine-permissions.ts` 61 -> 153 adds one
  `settlePermission` guard that claims and deletes the waiter first, answers only the captured
  current live connection for the same active turn (`livePermission`), fails synthetic fs tools
  where existing cleanup did, and emits one `permission.resolved`; resolving waiters stay visible
  in `rt.permissions` across the policy await. `engine-runtime.ts` 188 -> 187 routes turn-end
  cleanup and connection exit through the guard (connection exit still leaves open-tool failure to
  `failOpenTools`); `engine-lifecycle.ts` 140 -> 145 routes close and dispose through it;
  `engine-operations.ts` 229 -> 235 routes cancel through it. Late resolves return `{ ok: true }`
  when cleanup already settled. New `server/test/permission-race.test.ts` 218 lines, 4 tests
  (222 -> 226 tests, 29 -> 30 files): slow fake policy + fake fx `/fs-write`, HTTP permission
  route 200 `{ok:true}`, no `via-fs.txt`, one cancelled `permission.resolved` live and persisted,
  zero open waiters for close, cancel, connection exit and reconnect. Server TS 7,093 -> 7,195
  lines (51 files); README/AGENTS/CODING_STANDARDS updated. No schema/API/UI change; PR #54 UI
  untouched. Full evidence in `ITERATION_LOG.md`.

### B28 — Gate events must stay in turn order
- **Status:** done (PR #78, iteration 2026-12-20)
- **Severity:** high
- **Why:** turns emit `turn.ended` before awaiting gate classification (`server/src/engine-turn.ts:27-32,63-68`),
  so a later turn's gate can persist first; the reducer's last gate wins (`web/src/lib/reduce.ts:125-135`).
  Slow-gate probe gave gates B then A and final `VERIFIED` after a later `NO_CHANGES` turn (AUDIT).
- **Smallest fix:** serialize gate classification/emission per session/runtime in turn order (chain
  or queue prior gate work before emitting the next gate); do not change receipts or verdicts.
- **Acceptance criteria:** slow-gate turn A + fast turn B yields gate events A then B; final reduced
  gate is turn B's verdict; proof cards persist in turn order.
- **Done test:** slow-gate regression test passes; full baseline stays green.
- **Scope shipped (PR #78, 2026-12-20):** `engine-turn.ts` 75 -> 93 adds `queueGate`, a
  per-session Promise queue owned by each Engine (`gateQueues` map wired through
  `engine-types.ts` 215 -> 218, `engine-context.ts` 175 -> 176, `engine.ts` 299 -> 301).
  `finishBrokenTurn`/`finishTurn` keep their synchronous cleanup and `turn.ended` emission, then
  queue evaluation and emission in turn finish order; a failed prior job does not block later
  jobs, queued work checks disposal before classification and emission, and queue entries delete
  when drained. Receipts, verdicts, gate fields and the web reducer are unchanged. New
  `server/test/gate-order.test.ts` 130 lines, 1 test (226 -> 227 tests, 30 -> 31 files): fake
  gate sleeps 0.6 s only for receipts with `edit `, turn A `/fs-auto-twice` in auto mode, turn B
  `/compact` starts after A `turn.ended` and slow-gate marker; gates and persisted proofs keep
  order A then B with verdicts `VERIFIED` then `NO_CHANGES`, and reduced final gate is B's
  `NO_CHANGES`. Server TS 7,195 -> 7,219 lines (51 files); engine split 2,563 -> 2,587 lines.
  README/AGENTS/CODING_STANDARDS updated. No schema/API/UI change. Full evidence in
  `ITERATION_LOG.md`.

### B29 — Forged receipts and hidden shell writes must not fake or hide proof
- **Status:** done (PR #79, iteration 2026-12-20)
- **Severity:** high
- **Why:** raw ACP `kind` reaches the receipt line (`server/src/engine-tool-update.ts:18,59`,
  `server/src/gate.ts:16`), so a newline injects a passing check and returns `VERIFIED` (probe:
  forged check, no `turn.checks`). Pipeline/`||` commands return `other` before mutation scanning
  (`shell-verdict.ts:204-208`) so `echo ... | tee file` / `false || rm` record no edit. Arbitrary
  scripts and inline `python3 -c`/`node -e` bodies count as verify (`shell-verdict.ts:15-28`,
  `shell-verifiers.ts:111-118`).
- **Smallest fix:** validate/sanitize `kind`/`name` and escape every receipt field so one field is
  one safe token; scan pipeline/`||` segments for mutation while suppressing verify; stop
  classifying arbitrary scripts and inline interpreter bodies as checks, keeping known verifiers.
- **Acceptance criteria:** malicious `kind` cannot add a check line or change the verdict; the
  plain redirect and three pipeline/`||` probes return `isMutatingCommand === true`, with
  pipeline/`||` returning no verify; write-capable inline commands are not checks; known
  verifiers and normal receipts unchanged.
- **Done test:** focused unit tests for receipt sanitization, pipeline/`||` mutation, and inline
  interpreter commands pass; full baseline stays green.
- **Scope shipped (PR #79, 2026-12-20):** `gate.ts` 187 -> 214 adds `receiptToken` and
  `receiptCommand` percent escaping for every receipt field so one field is one safe token;
  `tools.ts` 221 -> 239 adds `sanitizeToolKind` (known ACP kinds only) and `sanitizeToolName`;
  `engine-tool-update.ts` 85 -> 87 and `engine-request.ts` 213 -> 215 validate/sanitize ACP
  fields at ingestion. `shell-verdict.ts` 250 -> 247 scans pipeline/`||` segments and redirects
  for mutation while suppressing verify, and stops trusting arbitrary script paths;
  `shell-verifiers.ts` 279 -> 338 keeps known verifiers (including `node --test`,
  `python3 -m pytest`, `mix test`) and rejects arbitrary scripts/inline bodies; write-capable
  inline bodies count as mutations, harmless inline bodies as other. `gate.test.ts` 95 -> 128
  (+2 tests: malicious receipt fields/no injected check, normal v1 receipt + escaping),
  `tools.test.ts` 461 -> 540 (+3 tests: pipeline/`||`, inline/scripts vs known verifiers,
  kind/name sanitation), `tool-honesty.test.ts` 250 -> 268 (+1 test with fake-fx
  `/forged-kind`). Fake-fx checks now use `node --test` and e2e/engine expectations follow.
  Unit tests 227 -> 233 (31 files unchanged), server TS 7,219 -> 7,324 lines (51 files), engine
  split 2,587 -> 2,591 total (2,290 module lines). No `.rt` change; Rattle parity stays green.
  No schema/API/UI change. Full evidence in `ITERATION_LOG.md`.

### B30 — Workspace file I/O must reject FIFOs, write atomically, and snapshot the executed edit
- **Status:** done (PR #80, merge `9a4fbf8318bc4c83afed6def5cc2e1d4eb9eb0c4`, iteration 2026-12-20)
- **Scope shipped:** `openReadFileNoFollow` opens with `O_NONBLOCK` and rejects non-regular files
  with a normal 400 error before reading, covering preview, ACP read and write pre-read.
  `performFsWrite` writes a same-directory temp file (exclusive create, mode preserved with
  `fchmod`), checks same dev/ino (or absence) before an atomic rename, cleans the temp on any
  failure, and records no snapshot or edit when the write fails; the original bytes stay intact
  including files over 2 MB. Preview-time snapshots were removed; snapshots are recorded from
  bytes read at approval/execution time for allowed writes, refreshed immediately before the
  actual fs write, and discarded for denied, failed-before-write and no-op edits (new
  `Store.deleteSnapshot`). Tests +8 (233 -> 241): FIFO preview, ACP read and write fail quickly,
  simulated ENOSPC on a 3 MB file keeps bytes and leaves no temp/snapshot/edit, atomic overwrite
  keeps mode and replaces the inode, no-op and rejected writes leave no snapshot/restore, and a
  pending write snapshots external bytes read at execution. Test-safety rule added
  (`QUALITY_STANDARDS.md`): no `deepEqual` on Buffers.
- **Severity:** medium/high
- **Why:** blocking open before `isFile()` hangs the daemon on a FIFO (`server/src/util.ts:90-96`;
  used by preview/read/write). In-place truncate+write can destroy files >2 MB with no snapshot
  (`engine-writes.ts:20,78-94`; ENOSPC probe left 16 bytes of 3 MB). Preview-time snapshots leave
  entries after denial and keep stale bytes if the file changes while pending
  (`engine-request.ts:38-41`, `engine-tool-update.ts:35`, `engine-writes.ts:22-24`).
- **Smallest fix:** reject non-regular files before blocking (non-blocking open/lstat then fstat)
  with a normal error; replace files via same-directory temp, mode preservation, same-inode check
  and atomic rename with temp cleanup; record/refresh snapshots from bytes read at execution for
  approval-gated writes and avoid/remove denied or no-op snapshots.
- **Acceptance criteria:** FIFO read/preview/write fails quickly (not timeout); failed large write
  preserves original bytes, leaves no temp and records no edit; rejected write has no snapshot or
  restore; external change while pending snapshots bytes immediately before the actual write.
- **Done test:** unit/route tests for FIFO timeout, simulated write failure, denied write and
  pending external change pass; full baseline stays green. All 5 fix mutations failed their
  matching new tests; restored tree passed.

### B31 — Phone running composer controls must not overlap
- **Status:** done (PR #82, merge `71e1606512bd8895a5a37f20f02d7a2dc37391e8`, iteration 2026-12-20)
- **Severity:** high
- **Why:** at 390×844 while running, Stop overlaps the model button by 34 px (`web/src/ide/Composer.tsx:247-284`);
  `elementFromPoint` on the model label returns Stop. Screenshots in the UX audit showed Stop
  covering `codex / gpt-6-1...`.
- **Smallest fix:** let the left tool row shrink/truncate or bound the model hint while running on
  phone width, reserving space for Stop/Steer; desktop unchanged.
- **Acceptance criteria:** at 390×844 running and pending-approval states, model and Stop/Steer hit
  boxes do not intersect and each is fully clickable; render-check stays at baseline 2 findings.
- **Scope shipped:** phone-only (`max-sm:`) layout in `web/src/ide/Composer.tsx`: footer and
  left tools use `min-w-0`/`flex-1`, the right Stop/Steer group is `shrink-0`, the model button
  can shrink and its label truncates (`codex / …`), and attach/model/Stop/Steer use `max-sm:h-11
  max-sm:min-w-11` (44 px targets). Stop is not shrunk, the model control stays clickable, and
  desktop (`>=sm`) classes are unchanged. `web/scripts/e2e.mjs` adds 5 measured checks at
  390×844 light/dark for running and pending approval plus 360 px both states: controls ≥44×44
  and inside the viewport, hit boxes do not intersect, sampled `elementFromPoint` points hit the
  right control, trial clicks on Stop/Steer pass, and a real model click opens the palette.
  Measured at 390 before: model `67..235` (168×32), Stop `201..269` (69×32), overlap 33.9×32;
  after: model `81..181` (100×44), Stop `189..265` (77×44), Steer `273..361` (88×44), 0 overlap,
  8 px gaps. At 360 after: model `81..151`, Stop `159..235`, Steer `243..331`, 0 overlap.
- **Done test:** branch checks: `npm test` 241/241 pass, typecheck, build, roles,
  `npm run e2e` PASSED 48 checks (was 43), seeded render-check PASSED on port 34605,
  `design:check` 2 baseline findings, `npm audit` 0; four fresh screenshots reviewed
  (running/pending × light/dark); independent reviewer safe to merge, no must-fix.

### B32 — Modal dialogs and phone sheets must contain focus and keep content reachable
- **Status:** done
- **Severity:** high/medium
- **Why:** Base UI dialogs leak focus after 5 Tabs and lack aria-modal/inert (`web/src/components/ui/dialog.tsx:40-59`;
  measured Settings sequence ends on background controls). FocusSheet phone drawers keep focus on
  the trigger; 12 Tabs hit background before Close (`web/src/chrome/FocusSheet.tsx:75-95`). The 62%
  snap hides content: expanded Proof bottom at y=958..978 outside 844, outer scroll has no range
  (`FocusSheet.tsx:44,90-92`). Dialog close is 16×16 (`dialog.tsx:55-58`).
- **Smallest fix:** make shared dialogs and drawers truly modal (initial focus inside, trap,
  background inert/aria-hidden, restore on close); size the sheet scroll body to the visible snap
  or open full/scrollable so wheel/touch scrolls content; give the dialog close a ≥24 px (prefer
  36 px) hit box around the same icon.
- **Acceptance criteria:** Tab cycles only inside open Settings/Palette and Sessions drawer;
  background inert/aria-hidden; focus enters drawer on open; expanded Proof/long Files content
  reachable by wheel/touch without handle drag; close hit box ≥24×24; render-check/e2e green.
- **Scope shipped:** New `web/src/lib/modal-focus.ts` (164 lines) saves the opener, focuses inside
  on open, traps Tab/Shift+Tab and stray focus, marks `#root` inert + `aria-hidden` while open,
  restores both on close, and returns focus to the opener or remaining top layer.
  `web/src/components/ui/dialog.tsx` (132 -> 157 lines) applies it to shared `DialogContent`,
  adds `aria-modal="true"`, and makes the close control 36×36 (`size-9`, centered) around the
  same 16 px icon with `aria-label="Close"`. `web/src/chrome/FocusSheet.tsx` (119 -> 143 lines)
  applies the same layer to the phone Vaul drawer with `role="dialog"`/`aria-modal="true"` and
  trigger/open-focus restore; sizes the sheet body with
  `calc(96dvh - var(--snap-point-height, 0px))`; removes the scrollport `pb-24` so `h-full`
  bodies (Sessions) get the full visible sheet height; and marks the scroll body
  `data-vaul-no-drag` + `touch-pan-y` so wheel/touch scroll while handle drag still changes
  snaps. Desktop `MorphingDialog` is unchanged; no new dependency. `web/scripts/e2e.mjs`
  (842 -> 1175 lines) adds 6 checks (48 -> 54): Settings/Palette/Sessions focus traps with
  aria-modal, inert root open/closed and focus restore, 36 px close box, 62% snap expanded Proof
  and long Files wheel+touch reachability without handle drag, handle drag between snaps, and
  full `New run` visibility at open. Measured before -> after at 390×844: Settings/Palette close
  16×16 -> 36×36; Settings Tab sequence escaped after Close -> cycles stay inside; Palette
  escaped -> `input ↔ Close`; Sessions drawer focus stayed on trigger and 12+ Tabs went through
  background -> focus enters Close and 14 Tab/Shift+Tab cycles stay inside; sheet scroll body
  range 0 (`clientHeight=scrollHeight=791`, Proof bottom y=958..998) -> 472 px visible body,
  Proof scroll range max 278, wheel and touch reach scrollTop 278, bottom line y=680..720; long
  Files inner scroll range max 1260; drawer top 354.5 -> 33.8 full snap -> 354.5 back; `New run`
  366×36 fully visible inside its clip at open. Web `src/` 10,910 -> 11,123 lines.
- **Done test:** branch checks: `npm test` 241/241 pass, typecheck, build, roles,
  `npm run e2e` PASSED 54 checks (was 48), isolated seeded render-check PASSED on free port
  34785, `design:check` 2 baseline findings, `npm --prefix web audit` 0; independent reviewer
  found one must-fix (Sessions `New run` clipped by `pb-24`), fixed and re-reviewed SAFE TO
  MERGE; fresh 390 light/dark screenshots for Settings, Palette, Sessions drawer, Proof and
  Files reviewed.

### B33 — Local secrets and data files need tighter boundaries
- **Status:** done (PR #86, merge `e9e0d4a`, iteration 2026-12-20)
- **Severity:** medium
- **Why:** `.config/gh/hosts.yml` and root `.config/gh` are not secret (`server/src/util.ts:118-129,159-173`;
  preview probe leaked `oauth_token: gho_example` via `server/src/diff.ts:174-182`). Data dir and
  files are 0755/0644 under umask 022 (`store.ts:23,72-74`, `store-events.ts:197,240`,
  `store-snapshots.ts:15-20`).
- **Smallest fix:** add `.config/gh` to root/path secret checks; create data dir 0700 and state,
  logs, compaction temp and snapshots 0600 (tighten existing data dir where safe); keep normal
  workspace behavior unchanged.
- **Acceptance criteria:** `.config/gh/hosts.yml` and root under `.config/gh` refused by preview,
  search, ACP read/write and snapshots; under umask 022 all created data dirs/files are 0700/0600.
- **Scope shipped:** `server/src/util.ts` (215 -> 256 lines) adds a case-insensitive `.config/gh`
  path-sequence guard to both `isSecretWorkspaceRoot` and `isSecretWorkspacePath` (lexical and
  resolved paths), plus `ensurePrivateDir`, `writePrivateFileSync` and
  `appendPrivateFileSync`. All files under `.config/gh` (`hosts.yml`, `config.yml`, token and
  nested files) are refused while `gh/notes.txt`, `.config/other/foo.yml` and
  `config/gh/hosts.yml` stay readable. `server/src/store.ts` (271 -> 276) creates/tightens the
  data dir 0700 and writes state/temp 0600; `store-events.ts` (437 -> 444) makes `sessions` 0700
  and log/compact temp/final 0600; `store-snapshots.ts` (91 -> 100) makes `snapshots` and
  session dirs 0700 and temp/final 0600; `engine-connection.ts` (137 -> 140) makes `logs` 0700
  and pre-creates/tightens the fx log 0600. Shared guards cover preview, search, file list/read,
  ACP read/write and snapshot/restore. New `server/test/private-data.test.ts` (115 lines) and
  fake-fx `/read-gh`, `/fs-write-gh`, `/write-gh`; unit tests 241 -> 245 (31 -> 32 files), server
  TS 7,435 -> 7,500 lines (51 files), web/e2e unchanged. Measured before -> after:
  `isSecretWorkspacePath(root, root/.config/gh/hosts.yml)` false -> true,
  `isSecretWorkspaceRoot(root/.config/gh)` false -> true, preview of write to
  `.config/gh/hosts.yml` leaked `oauth_token: gho_example` -> null with no `onBefore`, ACP
  read/write allowed -> blocked/file unchanged/no snapshots/restore refused, search 0 `.config/gh`
  hits; under umask 022 data dirs 755 -> 700 (existing 0755 tightened to 700 on open), state,
  session log, compacted log, snapshot and fx log 644 -> 600; mutation reverts fail 4 secret
  tests and the mode test.
- **Done test:** branch checks: `npm test` 245/245 pass (243 pass + 2 skipped without binaries),
  typecheck, build, roles, `npm run e2e` PASSED 54 checks, isolated seeded render-check PASSED
  on free port 44135, `design:check` 2 baseline findings, `npm --prefix web audit` 0;
  independent reviewer SAFE TO MERGE, no must-fix; mutation proof failed on reverted fixes.

### B34 — Dropped event logs must be visible and the lesson helper must be bounded
- **Status:** done (PR #88, merge `e3936cc`, iteration 2026-12-20)
- **Severity:** medium
- **Why:** `appendEvent()` catches all write errors and returns success while live SSE still emits
  (`server/src/store-events.ts:154-166`, `engine-events.ts:58-73`); probe showed live events that
  never persisted with no signal. `addLesson()` uses Node timeout SIGTERM-only and unbounded
  output (`server/src/fleet.ts:70-82`); stubborn harness still pending at 16 s.
- **Smallest fix:** track append failure and surface an operator-visible warning (health/state
  flag and/or non-persisted notice event), clear on success; run the lesson helper with explicit
  timeout + SIGKILL escalation and a capped output buffer, returning a bounded failure result.
- **Acceptance criteria:** append failure then recovery exposes an incomplete-log signal; a
  stubborn/noisy helper resolves within the bound, leaves no child and caps output.
- **Scope shipped:** `server/src/store-events.ts` (444 -> 476 lines) returns a structured
  `AppendResult`, adds `LogStatus` and `logStatus()`, tracks `droppedEvents` plus the last error,
  and clears the failure state on the next successful append. `store.ts` (276 -> 282) passes the
  result through and exposes `Store.logStatus()`. `engine-events.ts` (105 -> 133) still broadcasts
  live events; the first failed append of an episode emits one non-persisted warning `notice`
  (`tone: "warn"`), repeated failures do not flood, and the next successful append persists and
  broadcasts a recovery warning with the missed count (a failed recovery-notice append falls
  back to the live warning). `engine-state.ts` (20 -> 21) and `server.ts` (270 -> 271) expose
  `logs: { incomplete, droppedEvents, error }` in `/api/state` and `/api/health`. `fleet.ts`
  (83 -> 172) runs `addLesson` with an explicit 15 s timeout, SIGTERM then SIGKILL after 100 ms,
  a shared 1 MB stdout+stderr cap, a 250 ms hard-close safety net and bounded failure output
  (<=500 chars); no Node spawn `timeout` option. New `server/test/event-log-health.test.ts` and
  `server/test/lesson-helper.test.ts` (99 lines each); unit tests 245 -> 249 (32 -> 34 files),
  server 7,500 -> 7,657 lines (51 files), engine split 2,689 -> 2,718 total (2,446 module),
  web/e2e unchanged. Measured signal: with the `sessions` path blocked, live events still show
  and one warning `notice` appears; health/state report `logs.incomplete: true`,
  `droppedEvents: 2` and the error; disk lacks both dropped events. After restore the next emit
  persists, the flag returns to `{ incomplete: false, droppedEvents: 0, error: null }`, and a
  persisted recovery notice reports `2 earlier events were not saved`. Default stubborn helper
  resolved in 15,120 ms with `ok: false` and no live child; noisy helper over the test cap
  (1024 bytes) resolved promptly with bounded failure output and no live child.
- **Done test:** branch checks: `npm test` 249/249 pass (247 pass + 2 skipped without binaries),
  typecheck, build, roles, `npm run e2e` PASSED 54 checks, isolated seeded render-check PASSED
  on free port 44137, `design:check` 2 baseline findings, `npm --prefix web audit` 0;
  independent reviewer SAFE TO MERGE, no must-fix; mutation reverts failed the event-log test
  (failure reset), timeout test (delayed timeout), noisy test (removed cap) and both helper
  termination tests (SIGKILL downgraded to SIGTERM).

### B35 — Cover first-run folder picker and stop/steer end to end
- **Status:** done (PR #90, merge `527914a4b1ef7d765bbe2130dc5c560adf053af3`, iteration 2026-12-20)
- **Severity:** high (test risk)
- **Why:** e2e creates projects via `POST /api/projects` (`web/scripts/e2e.mjs:170,666`) and has 0
  references to `FolderBrowser`, `onPickFolder`, `Open this workspace`, `steer` or `/stuck`. A
  broken first-run picker or Stop/steer control ships silently; unit cancel tests bypass HTTP and
  UI (`web/src/ide/Composer.tsx:178-184,272-276`, `server/src/server.ts:206-211`).
- **Smallest fix:** add e2e checks: start plate opens FolderBrowser, picks the temp workspace,
  clicks `Open this workspace`, asserts workspace/start state; start `/stuck`, click Stop, wait for
  cancelled `turn.ended` and unlocked composer; send a steer while running and assert it reaches
  the run. No product behavior change.
- **Acceptance criteria:** new e2e checks pass and fail if `FolderBrowser`/`onPickFolder` or the
  Stop/cancel route breaks; e2e count increases above 43.
- **Scope shipped:** `web/scripts/e2e.mjs` 1,175 -> 1,315 lines, +3 checks (54 -> 57), no product
  behavior change: (1) empty start plate opens real `FolderBrowser`, clicks a temp workspace
  under home, clicks `Open this workspace`, asserts stored project path/name, new empty idle run,
  workspace in sidebar, enabled composer, then removes project/temp dir and returns to the start
  plate; (2) fresh run starts `/stuck` from the real composer, submits steer through the real
  `Steer` button, asserts server `turn.steered` and UI steer text plus `Steer` marker; (3) clicks
  real `Stop`, waits for `turn.cancel.requested` and cancelled `turn.ended` (default 15 s cancel
  grace), asserts Stop/Steer gone, Send visible, composer enabled, session idle, then sends a
  follow-up `/history-tail` prompt to `end_turn`.
- **Done test:** branch checks: `npm test` 249/249 pass, typecheck, build, roles, `npm run e2e`
  PASSED 57 checks, seeded render-check PASSED on free port 44237, `design:check` 2 baseline
  findings, `npm --prefix web audit` 0; independent reviewer approved; mutation proofs in a
  scratch copy: broken `FolderBrowser` pick failed `picked workspace is stored with its real
  path`, broken Stop POST failed `Stop requests a cancel` after steer passed, broken steer POST
  failed `server records turn.steered with the composer text while the turn runs`; all breaks
  removed and worktree clean except the intended diff.

### B36 — Fresh-checkout build page and user docs must match shipped behaviour
- **Status:** done (PR #92, merge `d1a3f1962045cdbc9f01b6cc1d55226344fab428`, iteration 2026-12-20)
- **Severity:** medium/low
- **Why:** with `web/dist` absent, `serveStatic` calls `resolveWithin` before the missing-build
  fallback (`server/src/static-serving.ts:64-68`) and returns 403 JSON instead of the setup page
  (`buildPage.ts:1-2`, `README.md:178`, `bin/fleet-ide:78`; `CONTRIBUTING.md:17` says 404).
  README says every changed file has a diff and can be undone (`README.md:20,150`) but shell edits
  have no diff/snapshot/restore (`engine-tool-update.ts:64-67`, `web/src/ide/RunChanges.tsx:71,107`).
  Docs omit required `curl` (`README.md:25`, `INSTALL.md:53-57`, `scripts/install-local.sh:8-12`);
  README says CI runs on every push (`README.md:208`) but `ci.yml:3-6` only pushes to `main` plus
  PRs; README/CODING_STANDARDS overstate Origin requirement (`static-serving.ts:21-24` accepts
  missing Origin).
- **Smallest fix:** handle missing/root static dir before `resolveWithin` and serve setup HTML for
  `/`; correct README/CONTRIBUTING/INSTALL wording for shell edit limits, `curl`, CI triggers and
  Origin (Host always required; Origin rejected when present). No visual redesign.
- **Acceptance criteria:** daemon with nonexistent `FLEET_IDE_WEB` serves 200 setup HTML for `/`;
  docs match code; doc links stay valid.
- **Scope shipped:** `server/src/static-serving.ts` 106 -> 117 lines: checks that `staticDir` is a usable directory before `resolveWithin`, so a missing/unusable static root serves 200 setup HTML with "web screen is not built yet" at `/`, 404 for other paths, and 403 stays for escapes under a real root. Added `server/test/server.test.ts` test `a missing FLEET_IDE_WEB directory serves setup HTML at the root` (+25 lines), new `server/test/docs-claims.test.ts` (51 lines) pinning README/INSTALL curl, shell edit no-diff/no-restore, CI triggers, Host/Origin and CONTRIBUTING setup-page wording. Updated README (shell undo limits, curl requirement, CI triggers, Origin wording, test count 251), INSTALL (curl check and requirement), CONTRIBUTING (curl requirement, setup page instead of 404, Origin wording), CODING_STANDARDS (Host always required; Origin rejected when present) and AGENTS (251 tests).
- **Done test:** branch checks: `npm test` 251/251 with proved binaries (249 pass + 2 skipped without), typecheck, build, roles, `npm run e2e` PASSED 57 checks, seeded render-check PASSED on free port 32817, `design:check` 2 baseline findings, `npm --prefix web audit` 0, markdown links 39 files/40 local links/0 broken; revert proofs in a scratch copy: removing the early static-root check failed the new test with `403 !== 200`, reverting README CI wording failed `docs-claims.test.ts`; focused `server.test.ts` + `docs-claims.test.ts` 16/16 pass after the test-count doc fix.

### v0.4.0 release and GitHub hygiene closeout
- **Status:** done (PR #104, merge `424467a1516fd15320dd6f2fb2474a0e357d30ac`, iteration 2026-12-20)
- **Why:** owner asked on 20 Dec 16:26 to update GitHub releases and keep hygiene on point after all merged work since v0.3.0 (tag `76e5e16`).
- **Scope shipped:** version bumped to `0.4.0` in `package.json`, `web/package.json`, `web/package-lock.json` root and `packages[""]`, `server/src/version.ts`; CHANGELOG `0.4.0` (2026-12-20) filled from merged PRs since v0.3.0 grouped Added/Changed/Fixed/Docs with measured facts and PR numbers, `[Unreleased]` left empty, compare/tag links updated; bug report form placeholder v0.4.0; PR template counts 267 tests (265 pass + 2 skipped CI) and e2e 62. README/INSTALL have no explicit version line. Annotated tag `v0.4.0` on release merge commit `424467a`; GitHub release published at https://github.com/cayleb-james2008/stolos/releases/tag/v0.4.0, not pre-release, notes match CHANGELOG section plus Upgrade line and evidence `267 tests, e2e 62, render-check pass`. Hygiene verified: only `main` after closeout cleanup, 0 open PRs/issues, `delete_branch_on_merge` true, issues on, wiki off, discussions off, homepage empty, description/topics unchanged, issue forms/config valid, 13 labels no duplicates, `docs/images/social-preview.png` tracked; owner manual upload of custom social preview remains.
- **Done test:** committed release head `16295cf`: `npm test` 267/267 with proved binaries (39 files; 265 pass + 2 skipped CI), typecheck, build, roles, e2e 62 checks, seeded render-check PASSED on free port 44151, design check baseline 2, web audit 0, markdown links 39 files/40 local links/0 broken, `git diff --check` clean; independent reviewer all must-fixes resolved; PR #104 CI green; main CI run `50691011899` green on `424467a`; tag commit check-runs success; live daemon `:4780` untouched (v0.1.1).

### B37 — Evidence-linked Retro lessons
- **Status:** done (PR #106, merge `fc91016eefe8aaac03c562e961ef199627e8bcee`, iteration 2026-12-20)
- **Owner rule:** every choice picks the option that makes it easiest and best for the user to complete any task.
- **Why:** lessons were prose in `lessons.md` with no link to the session that produced them, so failures repeated and the vault grew. Existing `lessons.md` must stay readable and editable by hand.
- **Scope:** structured `lessons.json` records with `id`, `evidence` (real session id, turn id, and proof/receipt/file:line when present), `kind` (`mechanical`, `judgement`, `navigation`), `scope`, `status` (`proposed`, `accepted`, `rejected`) and `seen_in`; automatic capture when a run ends; every candidate without a traceable moment is dropped and evidence is never invented; a lesson seen in 2+ separate sessions proposes a check or policy rule with target and why, proposed only and never auto-installed; generated `lessons.index.md` has one line per accepted lesson, hard cap 50 lines, 160 characters per line and a 2,000-token budget, loaded at session start while full bodies load on demand; Lesson inbox defaults to proposed newest first with one-click Accept and Reject with a short reason; missing/corrupt vault path fails clearly with no partial write; `lessons.md` is untouched.
- **Done test:** `server/test/lessons.test.ts` and `method.test.ts` cover evidence-or-drop, 2+ session promotion with no auto-install, 50-line cap with clear 51st failure, accept/reject status and index update, missing/corrupt vault clear errors with no partial write, and existing prose load; each proved by a revert. Browser e2e opens the inbox from the UI, shows two evidence-linked proposals from a seeded session, accepts one and reads `lessons.index.md`; full release gate (tests 277/277, typecheck, build, roles, e2e 64 checks, seeded render-check PASSED on free port 38619 and absent-default-vault port 48327, design baseline 2, audit 0, links 39 files/40 links/0 broken, diff check clean) green; fix commit `8fd794e` makes a missing default vault show an empty inbox while configured missing paths still fail clearly; PR #106 CI green.
- **Risks:** deterministic extraction only catches recorded failure patterns, not every good or bad judgment; structured store writes two vault files and rollback is best effort; the index cap surfaces as an accept error until a lesson is rejected.

### B38 — Proof contract before edit
- **Status:** done (PR #108, merge `8d7b154fb460fd1d6ad2b1990fa13707416d46c0`, iteration 2026-12-20/21)
- **Owner rule:** every choice picks the option that makes it easiest and best for the user to complete any task.
- **Why:** proof is judged after the edit, so an agent can finish a turn without agreeing upfront what real check will prove done. A written contract makes the user's "done" visible before work starts.
- **Scope:** before the first edit in a turn, record a compact done contract from a runnable check or explicit no-check choice; show it in the run header; gate verdicts and proof receipts cite the contract; no contract blocks urgent non-edit work.
- **Done test:** a turn with edits shows the agreed contract before the first diff and the proof sheet says whether it was met; e2e covers contract display and mismatch; unit tests prove a missing contract is reported honestly and revert proofs fail without each guard. Full release gate green. B38 gate (branch): 300/300 unit tests with proved binaries (43 files; 297 pass + 3 skipped in CI), typecheck, build, roles, e2e 68 checks, seeded render-check PASSED on free port 32833, design baseline 2, web audit 0, `git diff --check` clean; all five revert proof groups (bad patch, missing baseline, pure question, both-side parity, no-op eval) failed then restored green; proved Rattle gate rebuilt (`46c46d82…` binary, `532dbf13…` theorem); PR #108 CI run `50708505529` green.
- **Risks:** adding friction before edits; contract wording can become stale if the task changes; must not turn into another mandatory form.

### B39 — Replay-linked proof ledger
- **Status:** done (PR #110, merge `48195d9e57bdb6419db6d34a4343cbb640d5b630`, feature commit `bcb2765`, iteration 2026-12-20/21)
- **Owner rule:** every choice picks the option that makes it easiest and best for the user to complete any task.
- **Why:** proof verdicts, receipts, edits and checks live in session logs and become harder to connect across replay pages and searches. A ledger makes each proof traceable to its replay moment.
- **Scope:** derive a bounded proof ledger from real event logs (turn id, verdict, proof summary, checks, edits, replay seq); link each proof card and search result to its turn/seq; do not store a second source of truth or invent missing hashes.
- **Done test:** seeded runs show ledger rows that open the matching replay turn; pagination and cross-run search keep links valid; unit tests cover missing/duplicate events and revert proofs fail without each guard. Full release gate green.
- **Risks:** full log reads can cost CPU; ledger must stay bounded; compaction can merge events and must keep stable seq links.
- **Chosen option:** reuse existing stable event identity `seq` and the existing session replay transcript/event log; add `evidenceEventIds` plus per-item seqs and one read-only focus path in the existing transcript. No separate ledger file, new endpoint or second log format. Why: smallest, always tied to the real log, stable across restart/compaction, no extra writes.
- **B39 gate (branch):** 307/307 unit tests with proved binaries (45 files; 0 skipped), typecheck, build, roles, e2e 74 checks, seeded render-check PASSED on free port 42183, design baseline 2, web audit 0, `npm run core:prove` passed (15/15 parity; gate binary `9dcaac8c…`, theorem `8b91edbe…`; policy `cfdb2eed…`/`da08432e…`), `git diff --check` clean; all four revert proof groups (evidence IDs/collector, ReplayLink hidden, gate validation bypassed, legacy link area shown, foreign-session accepted) failed as expected then restored green; PR #110 CI run `50720907847` green.

### B40 — Risk-tiered autonomy
- **Status:** queued, not started (iteration 2026-12-20)
- **Owner rule:** every choice picks the option that makes it easiest and best for the user to complete any task.
- **Why:** one approval per reversible edit slows routine work, while one-way doors (delete, force-push, publish, spend, live service changes) must always ask. Tiering by risk keeps the user in control where it matters and out of the way where it is safe.
- **Scope:** classify edits reversible vs one-way; reversible edits in a turn can proceed after one batch approval per turn; one-way doors always ask individually with explicit copy; record the chosen tier and approval reason; no silent widening of existing permissions or policy kernels.
- **Done test:** unit tests prove reversible batch approval covers only reversible edits and one-way doors still prompt individually; e2e shows one batch approval for reversible edits and an individual prompt for a one-way door; revert proofs fail without each guard. Full release gate green.
- **Risks:** a wrong classification could auto-approve a destructive action; must fail closed and keep the existing policy/gate rules authoritative.
