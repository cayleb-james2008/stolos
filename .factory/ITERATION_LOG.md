# Iteration log

## 2026-12-20 — Factory bootstrap (bootstrap item)

- **Control state:** running (default).
- **Shipped:** Factory setup in one branch/PR (`factory/setup`): updated `AGENTS.md` (product,
  stack contract, commands, docs/records, publish rules, key rules), added
  `.agents/skills/project-factory/SKILL.md`, added `.factory/` records with the deep audit results
  in `BACKLOG.md`, `DECISIONS.md`, `PROJECT_STATE.md`, `ARCHITECTURE.md`, `REQUIREMENTS.md`,
  `QUALITY_STANDARDS.md`, `METRICS.md`, `CONTROL.md`, `EXECUTION_STATE.json`.
- **Audit scope:** 8 read-only subagents with file:line evidence: project scout, architecture,
  front end (real browser at desktop 1440×900 and phone 390×844, light/dark, 19 screenshots),
  Rattle/policy kernel, quality (full checks repeated, flake analysis, weak/empty tests),
  security/reliability, GitHub hygiene, incomplete work.
- **Key findings that shaped the backlog:** empty-run search unreachable; phone run header ~40%
  viewport; README has no screenshots/diagrams and uses undefined internal terms; section 9 of
  `docs/rattle-backend-plan.md` and ADR 0007 consequences stale; secret-directory bypass when the
  project root itself is a secret dir; gate temp files not 0600/0700; full-log sync reads and SSE
  unbounded buffering; policy source label dropped at runtime; background-toast e2e race; vault
  uses fixed paths and injects placeholder text; launcher `stop` cannot stop a nohup fallback
  daemon.
- **Checks at base `76e5e16`:** tests 168 pass local with proved binaries (166 pass + 2 honest
  Rattle parity skips without binaries — CI case), typecheck pass, build pass, roles pass, e2e
  38/38, seeded render-check PASSED, `npm audit` 0 vulnerabilities. Factory PR checks: recorded
  on the PR; changes are docs and records only.
- **Base/merge commit:** base `76e5e16`; merged as PR #43 in merge commit
  `d91e591c3ddfaa492c7f07b56847f622cc36402a`. CI on PR #43: verify job pass (30s), browser
  end-to-end pass (3m42s). Independent review found 5 docs-only must-fix issues (home path in
  SKILL.md, B02/B20 overlap, B04 blocked by owner decisions, vague R6 done test, R1 shell-approval
  wording); all fixed before merge.
- **Open decisions:** D-05 through D-14 recorded in `DECISIONS.md`; standing decisions D-01–D-04
  preserved.
- **Next item chosen:** B01 — Search and All runs available from an empty run.

## 2026-12-20 — B01 Search and All runs available from an empty run

- **Why:** A new empty run hid the search trigger (`ChatHeader.tsx:177-190`), so Search and All
  runs were unreachable from the common starting state.
- **Change:** Removed the `transcript.items.length > 0` gate around the run-search `FocusSheet`
  in `web/src/ide/ChatHeader.tsx`; added e2e check on a fresh run that the trigger opens the
  sheet and the All runs tab is reachable, then closes it (`web/scripts/e2e.mjs:186-195`).
- **Implementer:** one implementer subagent, branch `factory/b01-empty-run-search`, commit
  `0e5bbd4`; independent read-only review verdict: safe to merge (evidence `ChatHeader.tsx:177-190`,
  `RunSearch.tsx:87-150`, `e2e.mjs:186-195`).
- **Checks (branch, exit 0):** `npm test` 168/168 pass 0 skipped with proved binaries; typecheck
  pass; build pass; roles `role-coverage: ok`; `npm run e2e` PASSED 39 checks (up from 38);
  isolated seeded render-check on port 4893 PASSED (product).
- **PR/CI:** PR #44, merge commit `1e598ba42c96049ddd7a066c73a804f4f67f8bcb`; CI verify pass 32s,
  browser end-to-end pass 3m38s.
- **Records updated:** B01 done, metrics/e2e 39, next item B02.
- **Next item:** B02 — Bring README and GitHub presence to taste-skill polish.

## 2026-12-20 — B02 README and GitHub presentation polish

- **Why:** A first-time engineer could not understand in one read what Stolos is, why to use it
  or how it works; README opened with etymology, had no committed screenshots/diagrams, and
  used internal names before defining them.
- **Change:** Rewrote `README.md` in first-time order (lead line + tagline, why, copy-paste
  quickstart, screenshots grid, how it works with run and architecture Mermaid diagrams,
  verified vs not verified, limits, docs links, licence). Defined Fleet/ACP/Fleet Method/proof
  receipt/gate/Rattle/policy kernel/mirror/Night Press/Day Press/Kairos at first use. Added real
  app captures at 1440×900 and 390×844 in both themes under `docs/images/`
  (`run-desktop-light.png`, `run-desktop-dark.png`, `run-phone-light.png`, `run-phone-dark.png`)
  plus `social-preview.png`. Updated GitHub description, homepage (repo URL), and topics
  (`coding-agent`, `developer-tools`). No product behaviour or Kairos styling changed.
- **Implementer:** one implementer (main agent), branch `factory/b02-readme`, PR #46.
- **Screenshots:** captured from an isolated fake-fx daemon on main with a clean `~/atlas-notes`
  workspace and renamed demo run; I inspected all four captures before commit; no private paths.
  The phone run header is still tall (known B03), recorded rather than fixed here.
- **Checks:** docs link check 29 local links 0 missing; `npm test` 168/168, 0 skipped; typecheck,
  build, roles pass. CI on PR #46: verify pass 26s; browser e2e failed twice on the known
  background-toast flake at `web/scripts/e2e.mjs:440-442` (toast detached while clicking Open
  run) and passed on rerun in 3m58s; first commit's CI run had passed in 3m53s. No product code
  changed. PR #46 merged as `95b10dad6dbe425e01ebad6064abe635d3d3c671`.
- **Review:** independent first-time-engineer review of PR #46 found 4 docs/records must-fix
  items (lead line audience, Why overstating approval for shell/auto modes, policy kernel gloss
  at first use, stale B02/B20 records and unapplied social preview); all fixed before merge.
  Reviewer confirmed all 4 screenshots and social card look real and unbroken, local links
  29/29, proofs/CI/vault/commands claims accurate.
- **Note:** `social-preview.png` is committed but the GitHub custom social preview must be
  uploaded in repo settings; tracked as remaining work in B20.
- **Next item:** B03 — Phone run header compact.

## 2026-12-20 — B03 Phone run header compact

- **Why:** At 390×844 the run header (plus top bar) took 339 px of 844 px, squeezing the
  transcript; phone screenshots showed it.
- **Change:** `web/src/ide/ChatHeader.tsx` now uses a phone-only (`max-sm:`) responsive grid:
  identity row (workspace files trigger + status pill), title row, status/activity row, meta row
  with icon-only Changes/Search controls (sr-only text keeps accessible names and test ids), and
  a single-row proof card that opens ProofDetail. Desktop classes are unchanged. Fresh phone
  screenshots replaced `docs/images/run-phone-light.png` and `run-phone-dark.png`; desktop images
  were pixel-identical so they stay.
- **Implementer:** one implementer subagent, branch `factory/b03-phone-header`, commits `192ada7`
  + `8879beb`, PR #48.
- **Measured header height (`header[aria-label="Run proof"]`):** 390 px → 135 px (limit 140),
  320 px → 153 px (meta wraps, no controls unreachable), 768 px → 245 px (test runner `/compact`
  run; 269 px on the implementer's populated run, unchanged tablet layout), 1440 px → 141 px
  (unchanged, light/dark identical). No horizontal overflow or clipped controls.
- **Checks (implementer and independent test runner, exit 0):** `npm test` 168/168; typecheck,
  build, roles pass; `npm run e2e` PASSED 39 checks; isolated seeded render-check on ports
  4898/4899 PASSED (product), Q1–Q5 at 1440/390 light+dark, spacing, controls, 4 renders + 2
  reduced-motion runs.
- **Review:** fresh read-only reviewer (did not write code): safe to merge; no must-fix findings.
  Noted phone proof label hidden behind sheet, 320 px header 153 px (allowed), `data-answers=1`
  now marks title only; render-check verified first-fold answers.
- **PR/CI:** PR #48 merged as `85ca9b568a128a536af1fe90c34746ec55a49953`; CI verify pass 34s,
  browser e2e pass 4m8s.
- **Next item:** B17 — Stop background-toast e2e race (assigned in this factory turn).

## 2026-12-20 — B17 Stop background-toast e2e race

- **Root cause:** the background page's enter transition could be throttled, leaving the Sonner
  toast outside the viewport while its default ~4 s auto-dismiss removed it during the click; the
  old `.last()` could also select an older exiting toast.
- **Change:** `web/scripts/e2e.mjs` calls `bringToFront()`, selects the front toast with `.first()`,
  waits for the "Open run" action and clicks it for both background approval and finish checks
  (no retry loop, assertions unchanged). `web/src/ide/appEvents.ts` gives both background action
  toasts an explicit `duration: 10000`.
- **Implementer:** one implementer subagent, branch `factory/b17-toast-flake`, commit `0b743c3`,
  PR #49.
- **Checks:** `npm test` 168/168; typecheck, build, roles pass; 3 consecutive `npm run e2e` runs
  each PASSED 39 checks (implementer: 49s each; independent test runner: 3/3 exit 0); isolated
  seeded render-check (ports 4911/4912) PASSED (product). CI on PR #49: verify pass 23s, browser
  e2e pass 3m35s on commit `0b743c3`.
- **Review:** fresh read-only reviewer (did not write code): safe to merge. Noted 10 s duration is
  a reasonable UX choice; moving `bringToFront()` before the prompt is a minor stronger option.
- **PR/CI:** PR #49 merged as `01b29e4b02f4636bc19e4952f7cbff60c94b42d4`; CI verify pass 27s,
  browser e2e pass 3m19s on records commit (earlier commit run: 3m35s).
- **Next item:** B04 — Settings shows the real daemon port.

## 2026-12-20 — B04 Settings shows the real daemon port

- **Why:** Settings showed hardcoded `127.0.0.1:4780`, so it was wrong whenever `FLEET_IDE_PORT`
  used another port.
- **Change:** `server/src/server.ts` adds `server: { host, port }` from `server.address()` to the
  existing `/api/state` payload; `web/src/lib/types.ts` types it; `SettingsDialog.tsx` renders
  `{state.server.host}:{state.server.port}` in the local-first note. No new setting, no copy or
  theme changes, B04b untouched.
- **Tests:** `server/test/server.test.ts` asserts `/api/state.server` equals
  `{ host: "127.0.0.1", port }` on a random port not 4780; `web/scripts/e2e.mjs` Settings check
  asserts the note includes `127.0.0.1:<actual e2e port>` and excludes `4780` (40 checks now).
- **Implementer:** one implementer subagent, branch `factory/b04-settings-port`, commit `c46cd75`,
  PR #50.
- **Checks (implementer and independent test runner, exit 0):** `npm test` 168/168; typecheck,
  build, roles pass; `npm run e2e` PASSED 40 checks; isolated seeded render-check on ports
  4915/4920 PASSED (product).
- **Review:** fresh read-only reviewer (did not write code): safe to merge; no must-fix findings.
  Minor note: bracket IPv6 host if the daemon ever binds `::1` (today fixed 127.0.0.1).
- **PR/CI:** PR #50 merged as `066f54a79b4837ac39aa6ae253ca431ea5b0bae6`; CI verify pass 24s,
  browser e2e pass 3m25s.
- **Next item:** B05 — Readable all-runs proof snippets (assigned in this factory turn).

## 2026-12-20 — B05 Readable all-runs proof snippets

- **Why:** All-runs search snippets showed raw receipt tokens (`end_turn`, `edit`, `check`,
  `fleet-gate-receipt v1`) because `receiptText` was joined into displayed text.
- **Change:** `server/src/run-search.ts` keeps matching against the same verdict + summary + raw
  receipt text, but returns a plain-prose Proof snippet from the verdict, summary and structured
  edits/checks (`Edited hello.txt`, `Checked node check.mjs passed (exit 0)`), with a safe
  parse fallback for older receipt-only stored gate events. Response contract unchanged.
- **Tests:** `server/test/run-search.test.ts` proves `end_turn`, `edit` and `check` still match a
  Proof result and the snippet has no raw receipt patterns, including legacy receipt-only
  events. `web/scripts/e2e.mjs` adds one deterministic All-runs check: fill `end_turn`, wait on
  the rendered Proof result, assert no `end_turn`/`fleet-gate-receipt` and plain "Last check
  passed" prose (no retry loop; wait on visible result). e2e now 41 checks.
- **Implementer:** one implementer subagent, branch `factory/b05-proof-snippets`, commit
  `a349743`, PR #51.
- **Checks (implementer and independent test runner, exit 0):** `npm test` 169/169 (0 skipped);
  typecheck, build, roles pass; `npm run e2e` PASSED 41 checks (single run, no retry); isolated
  seeded render-check on ports 4922/4925 PASSED (product).
- **Review:** fresh read-only reviewer (did not write code): safe to merge. Minor notes: legacy
  parsing turns receipt-escaped underscores in paths into spaces (structured events unaffected);
  large composed display text can set `truncated`; e2e checks `end_turn` and receipt header while
  unit tests cover raw edit/check line patterns.
- **B06 status:** marked blocked-owner (D-07 path policy); next unblocked item is B08.
- **PR/CI:** PR #51 merged as `25bd7c5fd7e75b89ec5568f98c0fe8f32e7f2816`; CI verify pass 29s,
  browser e2e pass 3m22s.
- **Next item:** B08 — Refuse project roots inside secret directories.

## 2026-12-20 — B08 Refuse project roots inside secret directories

- **Why:** `isSecretWorkspacePath` checked paths relative to the project root, so a workspace
  root equal to or inside `.ssh`, `.git` or an `.env*` directory bypassed the secret guard, and a
  symlink into one could bypass it too.
- **Change:** `server/src/util.ts` adds `isSecretWorkspaceRoot(folder)` checking the normalized
  lexical path and symlink-resolved target for `SECRET_DIRS` plus `.env*` segments.
  `server/src/store.ts` refuses secret roots in `addProject` (status 400), drops stored
  secret-root projects and their sessions from memory in `load()` without touching user files,
  and re-checks in `listProjects`/`getProject` so read routes refuse injected records.
- **Tests:** `server/test/store.test.ts` and `server/test/server.test.ts` cover add/load/read
  refusal for `.ssh`, `.ssh/sub`, `.git`, `.env`, `.env.local`, symlinks to `.ssh`/subdir/`.env`,
  session dropping, API 400/404 and normal project still working.
- **Implementer:** one implementer subagent (`factory/b08-secret-root`, commits `b45bfbe` +
  `0bac7f9`), PR #52.
- **Review:** first security review found one must-fix: `.env*` directory roots were not checked
  by the new segment helper. Fixed in `0bac7f9` and re-reviewed by a fresh security reviewer:
  safe to merge, no remaining must-fix. Residual bypasses: B15 path TOCTOU and the finite
  `SECRET_DIRS` + `.env*` list.
- **Checks (final commit, implementer and independent test runner, exit 0):** `npm test` 171/171
  (0 skipped); typecheck, build, roles pass; e2e 41 checks; isolated seeded render-check
  (ports 4928/4931/45073) PASSED (product).
- **PR/CI:** PR #52 merged as `e19d1891976d808f035c1a28468674ae848e4655`; checks green
  (verify 37s, browser e2e 3m25s).
- **Next item:** B09 — User-only temp permissions for gate receipts (assigned in this factory turn).

## 2026-12-20 — B09 User-only temp permissions for gate receipts

- **Why:** `evaluateReceipt` created its bridge temp dir and receipt file with default permissions,
  which could expose paths and commands; the policy bridge already created owner-only `0700`/`0600`
  paths.
- **Change:** `server/src/util.ts` adds one shared `writePrivateTempFile(dir, prefix, content)`
  helper: creates/tightens the temp dir to `0700` even when it pre-existed, creates the uniquely
  named file with exclusive `wx` at `0600`, then chmods it `0600` before returning. `gate.ts` and
  `policy.ts` both use it (no duplicated permission logic); gate still removes the file in
  `finally` and keeps its TS fallback/labels.
- **Tests:** `server/test/gate.test.ts` adds a Linux-gated test with a fake core that records live
  `stat -c '%a'` of the receipt file (`600`) and dir (`700`) and the receipt content while running;
  it also checks a pre-existing `0755` temp dir is tightened to `0700` and the receipt file is
  removed. Existing gate tests and gate/policy parity tests unchanged and passing.
- **Implementer:** one implementer subagent (`factory/b09-gate-temp-perms`, commit `65958c8`,
  merged main with `c51e905`), PR #53.
- **Review:** fresh security-minded independent reviewer: safe to merge, no must-fix. Minor note:
  `chmodSync(dir)` follows a directory symlink if an attacker pre-creates that owner-controlled path;
  temp file uses exclusive `wx`, and no settings/UI/copy changed.
- **Checks (final commit `c51e905`, implementer and independent test runner, exit 0):** `npm test`
  172/172 (0 skipped, gate and policy parity ran against proved Rattle binaries); typecheck, build,
  roles pass; e2e 41 checks; isolated seeded render-check (ports 4941/4957) PASSED (product).
- **Next item:** B10 — Bound daemon sync log reads and search cost.

## 2026-12-20 — B10 Bound daemon sync log reads and search cost

- **Why:** Every paging/search request read and compacted full event logs synchronously; raw and
  compacted caches were unbounded per session, and search parsed the whole log before keeping
  only the last `maxEventsPerSession` events.
- **Change:** `server/src/store-events.ts` adds a stat-validated compacted cache (dev/ino/size/
  mtimeMs/ctimeMs, explicitly invalidated after append, compaction rename, `forget`, missing file)
  used by `EngineEvents.eventsFor`, plus bounded raw and compacted caches (raw 32 sessions / 20k
  events / 8 MB source; compacted 8 sessions / 60k events / 24 MB source; oversized logs not
  cached). `readEvents(id, limit)` scans backward from EOF in chunks and returns the last valid
  raw events; `run-search.ts` requests `maxEventsPerSession + 1`, preserving exact last-N,
  truncation and result semantics. `store.ts` exposes the compacted reader. No protocol/UI change.
- **Tests:** `server/test/store-read-cache.test.ts` adds 4 tests (176 total): tail scan with
  corrupt/torn lines and multibyte boundaries; cache invalidation on append, same-size/same-mtime
  rewrite, compaction and forget; cache bounds; 50k-event synthetic log paging/search benchmark.
  Measured in-suite: cold 45.7 ms, 20 warm pages 25.2 ms, search 6.4 ms, total 77.3 ms, RSS delta
  59.8 MB, heap delta 15.2 MB (bounds 5 s / 2 s / 2 s / 8 s, 200 MB RSS, 160 MB heap).
- **Implementer:** one implementer subagent (`factory/b10-bound-log-search`, commit `b31a823`,
  PR #55, base actual main `664751e`).
- **Review:** independent read-only reviewer safe to merge, no must-fix. Notes: logs over 24 MB
  source still read/compact per request; one huge event line grows the tail carry buffer to that
  line. Existing paging/search tests pass; no docs/UI/records touched by implementer.
- **Checks (final commit `b31a823`, implementer and independent test runner, exit 0):** `npm test`
  176/176 (0 skipped); typecheck, build, roles pass; e2e 41 checks; isolated seeded render-check
  (ports 4963/4971) PASSED (product).
- **PR/CI:** PR #55 merged as `bb6977c4003f473bd35f784ab56aaa536f8973dd`; checks green
  (verify 37s, browser e2e 3m22s).
- **Next item:** B11 — Bound SSE buffering and daemon memory on slow clients.

## 2026-12-20 — B11 Bound SSE buffering and daemon memory on slow clients

- **Why:** `openEventStream` wrote every event and ping to each client with `res.write` and ignored
  backpressure, so one paused/slow socket could grow daemon memory without limit.
- **Change:** `server/src/event-stream.ts` adds `MAX_SSE_BUFFERED_BYTES = 1_000_000` per client.
  Each event/ping frame checks `res.writableLength + Buffer.byteLength(frame)` before writing; at
  the cap the server clears the ping, unsubscribes, and destroys the response and socket
  (idempotent cleanup on req/res close and error). Healthy clients keep independent streams and
  receive all frames; no protocol or UI change.
- **Client behavior:** EventSource sees `onerror`, the existing disconnected banner shows and
  blocks the composer, auto-retry uses `retry: 1500`, and the next `hello` reloads `/api/state`
  and reopens the active run; no stuck spinner. No custom error frame is sent because the slow
  socket is not draining; reconnect/resync is the honest signal.
- **Tests:** New `server/test/event-stream.test.ts` (176 -> 177 tests) uses a real HTTP server and
  paused raw socket, emits 32 KB events in bursts, asserts queued bytes never exceed the cap,
  slow response/socket are destroyed and unsubscribed, and a healthy client still receives all
  events before and after the drop; focused test 1/1.
- **Implementer:** one implementer subagent (`factory/b11-sse-backpressure`, commit `1eebad1`,
  merged main with `7d7b5b0`), PR #56.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Minor notes: a ping timer
  is still created if the stream closed before subscribe (callback returns immediately, timer is
  unref'd); test's `slowClosed === false` assertion is mildly platform-sensitive but true here.
- **Checks (final commit `7d7b5b0`, implementer and independent test runner, exit 0):** `npm test`
  177/177 (0 skipped); typecheck, build, roles pass; e2e 41 checks including reconnect banner
  clear and draft kept; isolated seeded render-check (ports 4983/5113) PASSED (product).
- **PR/CI:** PR #56 merged as `f92d51ac9b19775c3663b71488f10b154d3f7e1b`; checks green
  (verify 25s, browser e2e 3m37s).
- **Next item:** B12 — Expose policy source/hash in runtime events.

## 2026-12-20 — B12 Expose policy source/hash in runtime events

- **Why:** `evaluatePermission` already returned `source` and `policyHash`, but
  `engine-permissions.ts` dropped them from `permission.resolved` events and replay/UI could not
  show which policy kernel decided.
- **Change:** both evaluated paths in `server/src/engine-permissions.ts` now carry `source` and
  optional `policyHash`; cancel/recovery/teardown events still omit them. Added optional
  `PolicySource`/`PermissionResolvedData` types on server and web, `lastPolicy` replay state in
  `web/src/lib/transcript.ts`/`reduce.ts` that tolerates old records without the fields, and one
  small label in the existing `ChatHeader.tsx` meta row: `Policy: Rattle core · <8 hex>` with full
  hash in title, or `Policy: mirror`; legacy events show no label. No new panel, no layout churn;
  PR #54 unslop UI tokens/spacing/icons/sentence-case kept.
- **Tests:** new `server/test/policy-events.test.ts` (fake policy kernel env for rattle binary
  path with 16-hex hash on fs-write and shell paths; missing binary for mirror path with no hash)
  and `server/test/reduce.test.ts` legacy/malformed replay plus new label state; 177 -> 180 tests.
- **Implementer:** one implementer subagent (`factory/b12-policy-source-events`, commit `de2182b`),
  PR #57, base `f92d51a`.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Caveat: seeded
  render-check has no permission decision, so label wrapping/truncation at 390 px was checked by
  code inspection, not visually rendered in the seeded run.
- **Checks (final commit `de2182b`, implementer and independent test runner, exit 0):** `npm test`
  180/180 (0 skipped); typecheck, build, roles pass; e2e 41 checks; isolated seeded render-check
  (ports 5161/5171) PASSED (product).
- **PR/CI:** PR #57 merged as `75463d1e3e7c7090ed84c4c211f848d423f10572`; checks green
  (verify 29s, browser e2e 3m33s).
- **Next item:** B13 — Complete Rattle fallback and timeout tests.

## 2026-12-20 — B13 Complete Rattle fallback and timeout tests

- **Why:** The gate/policy parity tables covered valid verdicts/decisions but not timeout,
  non-zero exit, malformed stdout or malformed request for both kernels.
- **Change:** tests only. `server/test/gate-core.test.ts` and `server/test/policy-core.test.ts`
  add 8 fake-kernel tests (180 -> 188) covering each failure mode for both kernels. Timeout tests
  use hanging `exec sleep 10` scripts and assert the existing bounds (gate 8 s, policy 5 s);
  non-zero exit returns valid-looking stdout but exits 1; malformed stdout covers garbage, missing
  line, wrong values/case and empty; malformed request covers bad gate receipt (reaches kernel,
  exits 2 -> fallback) and unencodable policy request (TS mirror, binary never invoked, marker
  file absent). All assert `source: "ts"`, no hash, mirror verdict/summary or allowed/always equal
  to the TS mirror, and no bogus output leak. Existing parity tests keep their assertions; their
  temp dirs are cleaned in `finally`. No production code or timeout bounds changed; no behavior
  gap found.
- **Implementer:** one implementer subagent (`factory/b13-rattle-fallback-tests`, commit `69b6cc9`,
  merged main with `aeda018`), PR #58, base `75463d1`.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Focused gate/policy tests
  13/13 pass (gate timeout ~8002 ms, policy ~5001 ms).
- **Checks (final commit `aeda018`, implementer and independent test runner, exit 0):** `npm test`
  188/188 (0 skipped, ~8.5 s); with nonexistent core/policy paths 186 pass + 2 expected parity
  skips (~8.5 s); typecheck, build, roles pass; e2e 41 checks; isolated seeded render-check
  (ports 5211/5223) PASSED (product).
- **PR/CI:** PR #58 merged as `45afdb5ef6b798f788b2c78aa058c55d3e247d5e`; checks green
  (verify 37s, browser e2e 3m25s).
- **Next item:** B14 — Fix launcher stop fallback.

## 2026-12-20 — B14 Fix launcher stop fallback

- **Why:** `ensure_server` used nohup without recording a pid, a failed `systemd-run` was
  swallowed, and `stop` could only ask systemd to stop the unit, so a nohup daemon could not be
  stopped and `status` did not say how it was started.
- **Change:** `bin/fleet-ide` writes `${XDG_STATE_HOME:-$HOME/.local/state}/fleet-ide.pid` on
  nohup start, reports a failed `systemd-run` to stderr and falls back explicitly to nohup, and
  `stop` validates the pid is our daemon (`/proc/<pid>/cmdline` contains
  `<repo>/server/src/main.ts` and readable `FLEET_IDE_PORT` matches), sends SIGTERM, waits up to
  5 s (`FLEET_IDE_STOP_TIMEOUT`), then SIGKILL only if still alive, cleans the pid file, handles
  dead/malformed pids, refuses to kill a live stranger, calls systemctl stop, and verifies health
  is down. `status` prints health JSON then `fleet-ide: mode systemd (unit fleet-ide)`,
  `fleet-ide: mode nohup (pid N)`, or `fleet-ide: mode unknown (started outside fleet-ide)`.
  Stop prints `fleet-ide daemon stopped` or the still-running error; CLI commands/output shape
  kept. README launcher note updated.
- **Tests:** `server/test/launcher.test.ts` 10 tests (188 -> 193) with temp HOME/state, stubbed
  curl/systemctl/systemd-run and fake node with TERM trap: both start/stop modes, stale pid,
  failed systemd-run fallback, live stranger refusal, still-running refusal. No live daemon or
  4780 touched; fake processes cleaned up. Focused run 10/10 (~0.6 s), bash -n pass.
- **Implementer:** one implementer subagent (`factory/b14-launcher-stop`, commit `4fa8ec4`),
  PR #59, base `45afdb5`.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Minor notes: pid reuse
  window between check and signal; environ unreadable falls back to cmdline match; pid file holds
  only pid and is not mode-restricted.
- **Checks (final commit `94ebf5c`, implementer and independent test runner, exit 0):** `npm test`
  193/193 (0 skipped, ~8.3 s); typecheck, build, roles pass; e2e 41 checks; isolated seeded
  render-check (ports 5231/5302) PASSED (product). Records commit `94ebf5c` updates counts,
  backlog, README/AGENTS and `.factory/` state.
- **PR/CI:** PR #59 merged as `eea2495aaec97b0cc20592101442bbe9305539e4`; verify passed in 37 s,
  browser e2e job passed in about 4 min.
- **Next item:** B15 — Path TOCTOU and permission/steer robustness (first slice).

## 2026-12-20 — B15 Path TOCTOU, permission options and steer cleanup

- **Why:** Malformed permission options registered a waiter before validation, so the request
  could hang; steer requests had no timeout or waiter cleanup on timeout/cancel/close; file
  reads/writes re-checked paths and then opened by path, allowing a final-component symlink
  swap (TOCTOU).
- **Change (all three slice items landed):**
  1. `validatePermissionOptions` (`server/src/tools.ts`) validates options before waiter/card
     creation in `engine-request.ts` (non-empty array max 64, plain objects, unique non-empty
     string `optionId`, valid `kind`/`name`). Malformed requests get JSON-RPC `-32602 invalid
     permission options: ...`; no waiter, no permission events, no session attention, tool state
     untouched.
  2. Steer requests use `AbortController` entries in `Runtime.steers`, default 15 s timeout
     (`Engine` `steerTimeoutMs` / `FLEET_IDE_STEER_TIMEOUT_MS`), and are removed/aborted on
     timeout, cancel, turn end, connection exit, close and dispose. Timeout emits `Steer timed
     out after <N>ms — send it as a new prompt.`; aborted steers emit no stale notice.
     `AcpConn.request` accepts an optional `AbortSignal`, rejects aborted calls with `-32800`,
     and cleans pending entries/timers on abort, timeout, response, stdin failure and close.
  3. `O_NOFOLLOW` + fd-based helpers (`server/src/util.ts`) map `ELOOP` to `Symbolic link
     refused` (status 400). `project-files.ts`, `fs/read_text_file`, `performFsWrite` (fd
     snapshot read, `O_NOFOLLOW`, `O_EXCL` for new files, same dev/ino check before snapshot or
     write) and snapshot restore use them. Final-component symlink swaps between check and open
     are refused; parent-directory swaps still rely on `resolveWithin`; process-group kill
     remains a separate later item.
- **Tests:** 9 new tests (193 -> 202): `tools.test.ts` option validation, `engine.test.ts`
  malformed permission request (no waiter/events, idle), steer timeout/cancel/close cleanup, fs
  read swap refusal, and new `file-race.test.ts` deterministic swaps before `readProjectFile`
  open, before `performFsWrite` write open, and new-file creation; fake fx gained
  `/permission-malformed`, `/fs-read` and hanging steer handling.
- **Implementer:** one implementer subagent, branch `factory/b15-toctou-slice`, commit `9c90605`,
  PR #60, base `eea2495`.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Non-blocking notes:
  parent-directory symlink swaps remain check-based; new-file swap refuses via `EEXIST` on
  Linux; restore delete branch unlinks path (does not follow symlinks); malformed-options test
  checks no events/attention rather than inspecting the private map directly.
- **Checks (final code commit `9c90605`, implementer and independent test runner, exit 0):**
  focused 75/75; `npm test` 202/202 (0 skipped, ~8.2 s); with nonexistent core/policy binaries
  200 pass + 2 expected parity skips; typecheck, build, roles pass; e2e 41 checks; isolated seeded
  render-check (ports 5311/5312) PASSED (product). Records commit `49f7496` adds the B15 record,
  counts and backlog entry.
- **PR/CI:** PR #60 merged as `eb58b3fc4b93da371955abe0acdb53126d7a3d1d`; verify passed, browser e2e
  job passed.
- **Next item:** B16 — Add missing behavior tests.

## 2026-12-20 — B16 Add missing behavior tests

- **Why:** `server/src/method.ts` had no tests, web lib helpers were untested, the lesson route
  test asserted only status/body, product-rules silently skipped covered controls, and e2e had no
  Load earlier history/live-tail case.
- **Change (tests only, no production source change, no bug found):** new
  `server/test/method.test.ts` (5 tests: steps, kernel rules/conventions, readVaultMemory, caps,
  buildSystemPrompt with temp FLEET_IDE_VAULT); new `server/test/web-lib.test.ts` (4 tests:
  format/search/tools/markdown via existing Vite/Oxc toolchain in `web/node_modules`, temp dir
  cleaned, no new dependency); `server.test.ts` lesson test asserts helper stdout, argv and
  600-char cap; `web/scripts/product-rules.mjs` A1 now fails when `skippedCovered > 0` on either
  load; `web/scripts/e2e.mjs` new Load earlier history + live-tail case with test-only
  `/history-long` and `/history-tail` fake-fx commands (e2e 41 -> 43).
- **Mutation proofs (temporary edits restored):** label change, kernel rule 12 change, `## Now`
  disabled, decision cap widened and project line removed each failed the matching method test;
  empty lesson note failed lesson test; unmodified maskHome, removed search lowercase, removed
  toolSubtitle `$ ` and removed Markdown data-lang each failed web-lib tests; simulated
  skippedCovered=1 failed product-rules A1; loadEarlier merge replaced with current events failed
  e2e waiting for history message 1.
- **Implementer:** one implementer subagent, branch `factory/b16-missing-behavior-tests`, commit
  `cc68650`, PR #61, base `eb58b3f`.
- **Review:** independent read-only reviewer safe to merge, no must-fix. Non-blocking notes:
  web-lib test loader imports Vite internal dist path (fine at current version); e2e readiness
  uses a bounded 100 ms poll loop; e2e live-tail text uses `.last()` because header activity also
  shows latest text.
- **Checks (final code commit `cc68650`, implementer and independent test runner, exit 0):**
  focused 23/23; `npm test` 211/211 (0 skipped, ~8.2 s); with nonexistent core/policy binaries
  209 pass + 2 expected parity skips; typecheck, build, roles pass; e2e 43 checks, 3 consecutive
  local runs; isolated seeded render-check (ports 36291/5320) PASSED (product); product-rules A
  baseline 1 of 1 controls tested, 0 covered. Records commit `6998091` adds B16 records, counts
  and backlog entries B23/B24.
- **PR/CI:** PR #61 merged as `dc05ff1239884261746eedfa61a794ce90791df8`; verify and browser e2e
  jobs passed.
- **Next item:** B23 — Design guardrails for the factory.

## 2026-12-20 — B23 Design guardrails for the factory

- **Why:** The owner asked the factory to work from top design skills and current free UI
  libraries with taste around Google Antigravity, Claude Desktop and OpenCode Desktop
  (`stolos-design-taste.md`). Stolos had no design context file, standing design check or design
  duty, and the B12 policy label had not been rendered at 390 px.
- **Change:** new `docs/DESIGN.md` (product/audience, measured Day/Night Press tokens, 4 px
  spacing, 1.5 px Lucide, motion values/reduced-motion incl. `TextShimmer` live-state exception,
  colour/monospace rules, five taste rules, baseline); new `docs/adr/0012-design-tooling.md`
  (Impeccable Apache-2.0 v4.13.16 observed / v4.13.0 brief, 63 rules, no LLM; Hallmark sloplint
  MIT v2.0.0; unslop CC BY 4.0; Vercel web-design-guidelines MIT; not-adopted list; offline
  fallback); dev-only `web/scripts/design-check.mjs` (`npm run design:check`, not CI); design duty
  in `.factory/QUALITY_STANDARDS.md`; README docs link; AGENTS ADR range to 0012. Phone-only
  `ChatHeader.tsx` fix hides provider, context % and skills on `max-sm` only when a policy label
  exists; new `web/scripts/policy-label-check.mjs` seeds an isolated `/fs-write` run with
  permission approval and asserts the label at 390 light/dark on one 24 px meta row (159x16, no
  truncation/overflow).
- **Baseline:** `npm run design:check` reports 2 findings in `web/src`, both `overused-font`
  warnings on `web/src/index.css:9` (Geist) and `:12` (Geist Mono); baseline recorded, count
  should only go down. `npm run design:label-check` 2/2 checks pass; screenshots in ignored
  `web/.shots/` only, committed `docs/images` unchanged.
- **Implementer:** one implementer subagent, branch `factory/b23-design-guardrails`, commit
  `4b655da`, PR #62, base `dc05ff1`.
- **Review:** first review found one must-fix: DESIGN.md claimed no looping shimmer/gradient text
  while `TextShimmer` loops for the running activity label. Fixed in DESIGN.md (names the single
  live-state exception and JS `useReducedMotion` plain `--ink-2` fallback) and rechecked safe to
  merge. Other checks: tokens match tokens.css/motion.ts; ADR licences/versions match brief and
  observed tool; phone fix minimal and desktop/no-policy phone unchanged; docs links 31/0 broken.
- **Checks (code commit `4b655da` plus doc fix, implementer and independent test runner, exit 0):**
  `npm run design:check` 2 findings at baseline; `npm run design:label-check` 2/2; docs links
  31/0 broken (implementer full docs check 37/0); `npm test` 211/211 (0 skipped); typecheck,
  build, roles pass; e2e 43 checks; isolated seeded render-check (ports 5341/5342) PASSED
  (product).
- **Next item:** B24 — Migrate remaining Radix primitives to Base UI.

## 2026-12-20 — B24 Migrate remaining Radix primitives to Base UI
- **Base/PR:** base `c504775` (after B23 merge); branch `factory/b24-base-ui-primitives`;
  PR #63; commits `a518529` (migration) and `1abc6b3` (restore dialog title/description wrapper
  defaults from review). One PR.
- **Change:** moved the last three direct Radix primitives to Base UI 1.9.0 with no UI redesign.
  `web/src/components/ui/collapsible.tsx` maps Base UI `Root`/`Trigger`/`Panel` to the existing
  `Collapsible`/`CollapsibleTrigger`/`CollapsibleContent` API and adapts `onOpenChange` to a
  single boolean. `web/src/components/ui/dialog.tsx` maps Base UI
  `Root`/`Trigger`/`Portal`/`Backdrop`/`Popup`/`Title`/`Description`/`Close`, keeps old exports
  and markup/classes, exports local `DialogProps` (used by `command.tsx`), and keeps
  `DialogTitle`/`DialogDescription` wrapper classes (`tracking-tight`, `leading-none`,
  `text-muted-foreground`) with forwarded refs. `reasoning.tsx` uses a local
  `useControllableState` (`web/src/lib/use-controllable-state.ts`) modeled on Base UI's
  controlled-state contract; no dependency added. `task.tsx`/`tool.tsx` chevrons key off Base UI
  Trigger `data-panel-open`. Removed the Radix guard regex from `role-coverage.mjs`; Base UI guard
  remains. Removed `@radix-ui/react-collapsible`, `@radix-ui/react-dialog` and
  `@radix-ui/react-use-controllable-state` from `web/package.json` and lockfile root. Remaining
  `@radix-ui/*` entries are transitive via `@assistant-ui/react` -> `radix-ui`, and `cmdk`/`vaul`.
  ADR 0012 now records Base UI as the one primitive base dated 2026-12-20 with the removed
  packages.
- **Review:** independent review found one must-fix: `DialogTitle`/`DialogDescription` had lost
  their default wrapper classes; fixed in `1abc6b3` and rechecked. Other areas checked safe:
  wrappers/hook semantics, `data-panel-open` exists in Base UI 1.9.0, dependency/lock scope,
  ADR wording, no stray changes.
- **Checks (real output, exit 0):** `grep -rn "@radix-ui" web/src server web/scripts` empty;
  `npm test` 211/211 (0 skipped; 209 + 2 parity skips without Rattle binaries); typecheck,
  build, roles pass; e2e 43 checks; isolated seeded render-check (fake fx, `/compact`) PASSED
  (`product`); committed `docs/images/*.png` hashes unchanged. Baseline vs after render-check:
  3/4 `page-*.png` byte-identical; `page-1440-dark.png` differed only in the elapsed-time pill
  (52s vs 53s, 49 px). `npm run design:check` 2 findings at baseline; `npm run design:label-check`
  2/2; docs links 31/0 broken. Manual Playwright on seeded isolated UI at 390x844 and 1440x900:
  all six dialogs (Settings, Command palette, Start a run, Workspaces, Manage run, Record a
  lesson) open by mouse/Enter/Space and close by mouse X/Escape/outside click; Tool, Reasoning
  and desktop-only Task/Fleet method collapsibles toggle by mouse/Enter/Space with matching
  `aria-expanded`/panel visibility. Notes: dialog animation utility classes were already inert
  before this change (no visible motion change); Base UI lazy dialog chunk is larger (52.9 kB /
  17.8 kB gzip vs 2.0 kB / 0.8 kB).
- **Next item:** B18 — Gate/policy spawn off the event loop and smaller temp handling.

## 2026-12-20 — B18 Gate/policy spawn off the event loop
- **Base/PR:** base `0cd9c5c` (after B24 merge); branch `factory/b18-async-bridge`; PR #64;
  commit `3ec3cca`.
- **Change:** moved Rattle bridge calls on runtime paths from `spawnSync` to async `spawn`.
  New `server/src/kernel-spawn.ts` runs the binary with a 1 MB stdout cap and SIGTERM plus
  SIGKILL fallback after the same timeout bounds (policy 5 s, gate 8 s). `policy.ts` adds
  `evaluatePermissionAsync` and `gate.ts` adds `evaluateReceiptAsync`, preserving input format,
  output parsing, `source`/`policyHash`/`coreHash` labels, TS-mirror fallback and private
  0700/0600 temp files removed in `finally`. `engine-permissions.ts` and the permission POST
  route await the async policy decision and still return `{ok:true}`; `engine-turn.ts`
  `finishTurn`/`finishBrokenTurn` await the async gate decision so HTTP/SSE stay free during slow
  kernels. Synchronous `evaluatePermission`/`evaluateReceipt` remain only for the unchanged
  synchronous parity/unit tests; no runtime path uses `spawnSync`. No API, UI, copy or settings
  change. Temp handling stays secure as in B09; no smaller temp format change was needed.
- **Tests:** New `server/test/bridge-async.test.ts` (211 -> 212) boots an isolated HTTP server +
  Engine + fake fx with slow fake policy and gate kernels (`exec sleep 12`). While both are
  pending, `/api/health`, `/api/state`, SSE `hello` and a live `session.created` frame complete
  promptly; policy and gate time out near 5 s and 8 s, fall back to `source:"ts"` with no hash,
  and remove temp files. `gate-core.test.ts` and `policy-core.test.ts` unchanged. Existing engine
  tests only gained `await` on `resolvePermission`; assertions unchanged.
- **Review:** independent reviewer safe to merge. Noted non-blocking edge: a concurrent cancel or
  disconnect during a slow policy evaluation could leave the resolved permission event describing
  a decision for a turn that already ended; acceptance criteria met and follow-up not widened.
  Tests/typecheck/build/roles/e2e/render-check/design checks passed in implementer,
  independent test runner and parent runs.
- **Checks (real output, exit 0 unless noted):** `grep -rn spawnSync server/src` finds only the
  sync test helper wrappers (`gate.ts`, `policy.ts`); `npm test` 212/212 (0 skipped; without
  Rattle binaries 210 pass + 2 parity skips); `npm run typecheck`, `npm run build`, `npm run roles`
  pass; `npm run e2e` 43 checks; isolated seeded render-check (fake fx, `/compact`) PASSED
  (`product`); `npm run design:check` 2 findings at baseline; `npm run design:label-check` 2/2.
  `npm run core:prove` not run because `.rt` sources, mirrors and receipt formats did not change.
- **Next item:** B19 — Fix stale docs contradictions.

## 2026-12-20 — B19 Fix stale docs contradictions
- **Base/PR:** base `e842727` (after B18 merge); branch `factory/b19-stale-docs`; PR #65;
  commits `e31728a` (docs corrections) and `52f6fa4` (review detail fixes). Docs-only.
- **Why:** Rattle plan still said the gate was the only Rattle runtime decision and policy waits,
  proposed JSONL for policy while the shipped v1 is permission-only `argv[1]` tab/line, and
  described sync bridges; ADR 0007/0008 listed paging/search/lazy splitting/large splits as
  deferred though shipped in v0.3.0; ADR 0009 status still said only the gate was adopted;
  `core/rattle/README.md` callers and README omitted B18 async bridge wording. README engine
  split/policy kernel rows were already fixed by B02 and CI count already 210 pass + 2 skipped of
  212 from B18; verified rather than rewritten.
- **Change:** `docs/rattle-backend-plan.md` current-state rows now use
  `evaluatePermissionAsync()`/`evaluateReceiptAsync()` via `server/src/kernel-spawn.ts` (5 s/8 s
  timeouts B18), B09 0700/0600 temp cleanup, shipped permission-only tab/line protocol and
  binary-present rollout; Phase 1/4/9 notes separate plan history from shipped state, and
  section 9 adopts gate + policy v1 while remaining slices wait. ADR 0007/0008 gained dated
  `Updated (2026-12-20)` notes (paging, cross-run search, React.lazy bundle split, engine and
  other module splits shipped; tail-scan restart recovery still waits); original text kept.
  ADR 0009 status/consequences include policy v1 and async runtime. `core/rattle/README.md`
  caller paragraphs updated. README added `kernel-spawn.ts` row and async bridge wording; CI
  count/current tables verified against code. No app code, UI/copy, tests or settings changed.
- **Review:** independent reviewer read changed docs against code and found must-fix detail
  mismatches: `server.ts` current line count is 318 not 313; B09 temp-permission/cleanup should
  not be attributed to B18; README wording should say parity/unit tests (gate.test.ts also uses
  sync helper); ADR 0009 consequence should say proved kernel verdicts/decisions. All fixed in
  `52f6fa4` and rechecked safe to merge. Independent test runner: docs-only scope; all checks
  pass. Link check: 0 broken across 40 markdown files/40 local links (+1 anchor) in implementer
  and reviewer runs; test runner 39 files/37 links, 0 broken.
- **Checks (real output, exit 0):** `npm test` 212/212 (0 skipped); `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks; isolated seeded render-check
  (fake fx, `/compact`, free port) PASSED (`product`, 4 renders + 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; `git diff --check` clean; `git diff e842727
  --stat` only 6 markdown files. Parity tests and `core:prove` not changed/needed (no `.rt` or
  mirrors/receipts changed).
- **Next item:** B20 — GitHub hygiene polish (may need owner/browser for social preview/wiki).

## 2026-12-20 — B20 GitHub hygiene polish
- **Base/PR:** base `2655a2d` (after B19 merge); branch `factory/b20-github-hygiene`; PR #66;
  commit `b3519c1` (templates, issue forms, CONTRIBUTING) plus this records commit.
- **Why:** B20 asked for a full PR template, optional issue-form config, a short contribution
  section, and confirmation of wiki/social-preview repository settings. No README, screenshots,
  `docs/images` or product code changed.
- **Change:** `.github/pull_request_template.md` now has What and why, Task, checks for
  `npm test`, `npm run typecheck`, `npm run build`, `npm run roles`, `npm run e2e`, seeded
  render-check, `npm run design:check` (baseline 2 findings), docs/CHANGELOG, sanitized screenshots
  if UI changed, `.factory/` records, and Could not run. Replaced `bug_report.md` and
  `feature_request.md` with issue forms `bug_report.yml` (steps, expected, actual, version, OS,
  logs; security notice) and `feature_request.yml` (gap, done, alternatives). Added
  `.github/ISSUE_TEMPLATE/config.yml` with `blank_issues_enabled: true` and contact links to
  `SECURITY.md` and `CONTRIBUTING.md` on `main`. `CONTRIBUTING.md` gained one short Reporting
  issues and pull requests section that matches the template; existing setup/rules text kept.
- **Settings checked:** GitHub API reports `has_wiki: false` and GraphQL
  `hasWikiEnabled: false`, so wiki is already off as the owner decided; no change needed.
  GraphQL reports `usesCustomOpenGraphImage: false` and the default
  `opengraph.githubassets.com` image, so the custom preview is not applied. Upload needs the
  owner in GitHub settings and was not attempted.
- **Review:** independent reviewer checked template script names against `package.json` and
  `ci.yml`, issue form fields/config, and scope. Found one must-fix: unquoted `description` with a
  colon in `bug_report.yml` broke YAML parsing. Quoted it; PyYAML parse and field schema checks
  pass, and reviewer rechecked safe to merge. Labels `bug` and `enhancement` exist in the repo.
- **Checks (real output, exit 0):** `npm test` 212/212 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, `/compact`, free port 37355) PASSED (4 renders, 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; issue form YAML parse/schema valid;
  `git diff --check` clean; working tree removed `web/.shots` and temp dirs. `CHANGELOG.md` not
  changed (no behavior or user-visible text change); `core:prove`/parity not needed (no Rattle
  sources changed).
- **Open decisions:** unchanged (D-05 to D-14). Wiki confirmed off per owner decision; custom
  social preview upload remains an owner step.
- **Next item:** B21 — Structural cleanup after features (first slice: extract one route group
  from `server.ts` and deduplicate tool-input parsing).

## 2026-12-20 — B21 slice 1: extract project read routes from server.ts
- **Base/PR:** base `e88a993` (after B20 merge); branch `factory/b21-routes-slice1`; PR #67;
  commit `3b1de3a` plus this records commit. Slice 1 only; tool-input parsing dedupe not started.
- **Why:** B21 allows one bounded slice per iteration. `server.ts` was 318 lines with inline
  routes above the 300-line rule. Project file/list/search reads are clean read-only routes
  that only need the store, so they are the first route group to move without any behavior
  or API change.
- **Change:** New `server/src/routes/projects.ts` (80 lines) exports one entry function
  `createProjectRoutes({ store })` returning `(method, url, parts, res) => Promise<boolean>`.
  It owns the exact original handlers for `GET /api/projects/:id/files`,
  `GET /api/projects/:id/file` and `GET /api/projects/:id/search`: same matchers, order, status
  codes, JSON bodies, headers, hidden/secret/path checks, async search, error rethrows and
  fallthrough for wrong methods/lengths. `server.ts` registers it after `POST /api/projects`
  (same relative order as before) and is 270 lines. No router dependency, framework, new package,
  route change, web/engine protocol/event/copy change, or tool-input dedupe. Docs updated:
  README project map row, `.factory/ARCHITECTURE.md` line counts/module note, line counts in
  `docs/rattle-backend-plan.md` and ADR 0007's current note. `docs/ARCHITECTURE.md` does not
  exist in the repo, so the architecture note is in `.factory/ARCHITECTURE.md`.
- **Parity evidence:** Registered path/method matcher list before and after is the same set in
  the same relative order. Temp parity script booted base `e88a993` and this branch on the same
  persisted data/workspace and compared status, content-type, cache-control,
  x-content-type-options and body bytes for 20 requests covering folder listing, text/binary
  preview, missing path, hidden/secret/traversal refusals, search/empty/too-long, bad/missing
  project IDs, bad encoding, extra path segments and wrong methods. **20/20 matched.**
- **Review:** independent reviewer compared moved handlers line by line against
  `e88a993:server/src/server.ts`, checked matcher order, status/headers/bodies, error behavior,
  no new dependency/cycle, no web/engine/copy changes, and docs counts. No behavior drift. Only
  remaining items were the pending `.factory/` record updates, completed in this commit and
  rechecked safe to merge.
- **Checks (real output, exit 0):** `npm test` 212/212 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, `/compact`, free port 44839) PASSED (4 renders, 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; `git diff --check` clean; `core:prove`/parity
  not needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed (no behavior or
  user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14).
- **Next slice:** B21 slice 2 — deduplicate tool-input parsing (`diff.ts:103-126` vs
  `web/src/lib/tools.ts:3-29`), then the remaining structural items listed in B21.

## 2026-12-20 — B21 slice 2: deduplicate tool-input parsing
- **Base/PR:** base `1b107db` (after slice 1 merge); branch `factory/b21-tool-parse-slice2`;
  PR #68; commit `2c27e93` plus this records commit. Slice 2 only; no search-heuristic work.
- **Why:** `server/src/diff.ts` and `web/src/lib/tools.ts` both extracted path/command from tool
  input, but with real behavior differences. Sharing the whole parser would have changed
  behavior; the identical part was the key-order string lookup and array `String()` join.
- **Change:** New neutral `shared/tool-input.ts` (19 lines) exports `TOOL_PATH_KEYS`,
  `TOOL_COMMAND_KEYS`, `firstStringField(record, keys, skipEmpty)` and
  `joinStringArray(value, separator)`. `server/src/diff.ts` (207 lines) keeps server policy:
  skip empty strings, accept raw command strings, support `input` plus `argv`/`commands` arrays,
  reject arrays, return `null` for missing paths, path key order.
  `web/src/lib/tools.ts` (68 lines) keeps web policy: first string including empty, no raw
  command strings or `input`/`argv`/`commands`, array objects treated as records, return `""`
  for missing paths. No tool names, argument shapes, defaults, error text, dependency or
  behavior changed. No shared module existed before; server and web do not import each other,
  so only the identical lookup/join moved to the new neutral module. A wider shared layer or
  different shared home needs an owner decision. Docs/current counts updated: README, AGENTS,
  `.factory/ARCHITECTURE.md`, `QUALITY_STANDARDS.md`, `REQUIREMENTS.md`, `METRICS.md`; test
  counts 212 -> 214, `diff.ts` 207, web `lib/tools.ts` 68, shared 19, server 51 files/7,046 lines.
- **Tests/parity:** `server/test/web-lib.test.ts` adds a 30-case side-by-side table covering
  malformed input, missing/extra fields, type mismatches, empty strings, raw command strings, key
  order, arrays, `input`/`argv`/`commands` and return types; `server/test/diff.test.ts` adds
  direct server-rule checks. Temp base-vs-branch script imported base `1b107db` and branch
  server/web parsers and compared **33 cases x 4 functions = 132 comparisons: all matched**.
- **Review:** independent reviewer compared old and new behavior case by case, shared module
  contents, layer/tsconfig/Vite/role checks, no new dependency or tool changes, and current docs
  counts. Found no behavior drift; only pending records, completed in this commit and rechecked
  safe to merge.
- **Checks (real output, exit 0):** `npm test` 214/214 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, `/compact`, free port 40511) PASSED (4 renders, 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; `git diff --check` clean; `core:prove`/parity not
  needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed (no behavior or
  user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14). A wider shared server/web layer or a different
  shared home needs an owner decision if wanted later.
- **Next slice:** B21 slice 3 — search heuristics dedupe (`web/src/lib/search.ts` vs
  `run-search.ts`), then the remaining B21 items.

## 2026-12-20 — B21 slice 3: deduplicate search heuristics
- **Base/PR:** base `526e23e` (after slice 2 merge); branch `factory/b21-search-slice3`;
  PR #69; commit `6557e31` plus this records commit. Slice 3 only; no tools/shell work.
- **Why:** `web/src/lib/search.ts` and `server/src/run-search.ts` both flattened whitespace and
  built the same lowercase 48-lead / 150-wide snippet window, but differ in inputs, clipping,
  limits, ranking, tool/proof text and truncation. Sharing the whole search would change
  behavior; only the identical snippet logic moved.
- **Change:** New neutral `shared/search-text.ts` (13 lines) exports `flattenSearchText(text)` and
  `searchSnippet(flat, needle)`. `web/src/lib/search.ts` (36 lines) keeps
  `String(text || "")`, transcript ordering/kinds, 120 result limit and no per-event clip.
  `server/src/run-search.ts` (292 lines) keeps query validation/error text (200-char limit,
  `Bad search query`, `Search query is too long`), 24k per-event clip and `truncated` flag,
  title/newest-first ordering, budgets, tool/proof text and B05 plain-proof display snippets.
  No change to search results, ranking, limits, error text, API shape, dependency, UI or
  dependencies. `shared/` is the neutral folder created by slice 2; server and web still do not
  import each other, so only the identical flatten/window moved there and a wider shared layer
  still needs an owner decision. Current docs/counts updated: README, AGENTS,
  `.factory/ARCHITECTURE.md`, `QUALITY_STANDARDS.md`, `REQUIREMENTS.md`, `METRICS.md`,
  `docs/rattle-backend-plan.md` and PR template; tests 214 -> 215, `run-search.ts` 292, web
  `lib/search.ts` 36, shared `search-text.ts` 13, server 51 files/7,042 lines; Kairos/Day Press
  and Night Press tokens untouched.
- **Tests/parity:** `server/test/web-lib.test.ts` adds a combined web/server characterization
  test for empty query, whitespace, case, punctuation, unicode, very long input, malformed/missing
  fields, limits and ordering; `server/test/run-search.test.ts` extends query parsing edge cases
  (null, undefined, whitespace, exact trim boundary). Temp base-vs-branch script imported base
  `526e23e` and branch web/server search functions and compared **36 web cases + 39 server cases
  = 75 comparisons: all matched** (covers snippet text, result order, error/truncation, title,
  proof display, limits, malformed data and 200/201-char queries).
- **Review:** independent reviewer compared old and new behavior case by case, shared module
  contents, imports/build, no API/dependency/UI change and B05 plain-proof behavior. Found no
  behavior drift; records were pending, completed in this commit and rechecked safe to merge.
- **Checks (real output, exit 0):** `npm test` 215/215 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, `/compact`, free port 39757) PASSED (4 renders, 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; `git diff --check` clean; `core:prove`/parity not
  needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed (no behavior or
  user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14). The quiet paper/graphite UI from PR #54 is
  untouched; a wider shared layer or different shared home still needs an owner decision.
- **Next slice:** B21 slice 4 — `tools.ts`/`shell.ts` placement, then engine context types,
  `ide/`/`components/fleet/` layering and `App.tsx` prop object.

## 2026-12-20 — B21 slice 4: tools.ts / shell.ts placement review
- **Base/PR:** base `9de9667` (after slice 3 merge); branch `factory/b21-placement-slice4`;
  PR #70; records-only commit, no source file changed. Slice 4 only.
- **Why:** the backlog asked whether `web/src/lib/tools.ts` and the shell code sit in the wrong
  layer against ARCHITECTURE.md. No documented rule moved them, so this slice recorded the
  finding and left placement for an owner decision instead of forcing a move.
- **Mapping:** `web/src/lib/tools.ts` (68 lines) formats tool path/cwd/command/output/input/
  subtitle text and is used by `web/src/lib/search.ts`, `web/src/ide/ChatHeader.tsx`,
  `web/src/ide/PermissionCard.tsx` and `web/src/components/fleet/FleetParts.tsx`; `lib/` is the
  neutral helper layer those three areas already import. `shell/fleet_ide_window.py` (128 lines)
  is the GTK/WebKit window launcher in the Entry/launcher row, called by `bin/fleet-ide:170`.
  `server/src/shell-parse.ts` (240), `shell-flags.ts` (164), `shell-vocab.ts` (62),
  `shell-verifiers.ts` (279), `shell-verdict.ts` (250) are the pure shell classifier in the
  Proof/policy row; `shell.ts` (3) re-exports `isCheckCommand`/`isMutatingCommand` from
  `shell-verdict.ts`; `server/src/tools.ts` (221) imports it mid-file at line 82 and re-exports
  both, and no other module imports `shell.ts` directly.
- **Decision:** no move and no code change. Documented layer rules do not clearly place
  `web/src/lib/tools.ts` or the shell code elsewhere: moving web tools to `ide/` would make
  `lib/search.ts` and `components/fleet/FleetParts.tsx` import the screen layer (more crossing);
  `shell/` already matches the launcher row and `server/src/shell*.ts` matches Proof/policy, and
  moving them to `shared/` or `core/` would break server/web separation or mix TS with Rattle
  kernels. BACKLOG B21 now records two options and their tradeoff and marks placement as an
  owner decision. ARCHITECTURE.md notes the review and unchanged placement.
- **Parity evidence:** `git diff --name-only 9de9667 -- server web/src shared` = 0 files. Temp
  base-vs-branch script imported base and branch `web/src/lib/tools.ts`, `server/src/shell-verdict.ts`
  and `server/src/tools.ts` and compared **153 cases across the mapped functions** (tool path/cwd/
  command/output/input/subtitle; shell check/mutation commands; check/mutation/execute tool,
  exit-code, passed and normalized-path helpers): all matched.
- **Review:** independent reviewer confirmed no source change, import map and documented rules
  match the finding, existing `shared/tool-input.ts`/`shared/search-text.ts` and UI untouched.
  Found two records must-fix items (CI PR label in METRICS and premature review wording in
  this log); both fixed in the follow-up commit.
- **Checks (real output, exit 0):** `npm test` 215/215 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, `/compact`, free port 36063) PASSED (4 renders, 2 reduced-motion runs);
  `npm run design:check` 2 findings at baseline; `git diff --check` clean; `core:prove`/parity not
  needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed (no behavior or
  user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14) plus the new B21 slice 4 placement decision
  recorded in BACKLOG B21. The quiet paper/graphite UI from PR #54 is untouched.
- **Next slice:** B21 slice 5 — engine context types, then `ide/`/`components/fleet/` layering
  and `App.tsx` prop object.

## 2026-12-20 — B21 slice 5: engine context types single home
- **Base/PR:** base `f026f6c` (after slice 4 merge); branch `factory/b21-engine-context-slice5`;
  PR #71; code commit `22f8a28` plus this records commit. Slice 5 only. Also closes the slice 4
  placement item: the orchestrator chose Option 1 (keep current placement) because no documented
  architecture rule demands a move and Option 2 would add cross-layer imports for no behaviour
  gain; `server/src/tools.ts` mid-file `shell.ts` import and the 3-line `shell.ts` barrel stay.
  `shared/tool-input.ts` and `shared/search-text.ts` are unchanged.
- **Why:** the engine context was redeclared across 12 engine modules plus `EngineHost` in
  `engine-context.ts` and `EngineEmit` in `engine-recovery.ts`, with overlapping field lists that
  could drift. The field set carries server `Store`, `AcpConn`, `Runtime`, `TurnRuntime` and
  `PermissionWaiter`, so its home is server-side `server/src/engine-types.ts`; web never needs it
  and `shared/` is not appropriate.
- **Sites mapped (base `f026f6c`, field by field):** `engine-connection.ts:10 ConnectionCtx`,
  `engine-lifecycle.ts:7 LifecycleCtx`, `engine-notifications.ts:5 NotificationCtx`,
  `engine-operations.ts:11 OperationsCtx`, `engine-permissions.ts:8 PermissionCtx`,
  `engine-request.ts:11 RequestCtx`, `engine-runtime.ts:9 RuntimeCtx`, `engine-sessions.ts:8`
  `SessionCtx`, `engine-tool-update.ts:8 ToolUpdateCtx`, `engine-turn.ts:9 TurnCtx`,
  `engine-writes.ts:10 WriteCtx` and `:129 SnapshotCtx`, `engine-context.ts:26 EngineHost`,
  `engine-recovery.ts:8 EngineEmit`, plus the inline `engineState` parameter type at
  `engine-state.ts:8`. Inline helper views `{ emit: EngineEmit }` and
  `{ store; isDisposed; emit }` in `engine-runtime.ts`/`engine-writes.ts` also became `Pick`s.
- **Change:** `server/src/engine-types.ts` (215 lines) now defines `EngineContext` once and
  exports `EngineHost`, `EngineEmit`, the 12 Ctx aliases and `EngineStateCtx` as documented
  `Pick`/explicit-field views. `LifecycleCtx` matches its old copy and narrows
  `finishBrokenTurn` to `status: "idle" | "error"` (master `EngineContext` uses
  `SessionRec["status"]`); `EngineStateCtx` adds `fxVersion` and `fxReady`; `EngineHost.onConnExit`
  narrows `conn` from `any` to `AcpConn` (all callers already passed `AcpConn`). The 12 local
  declarations, `EngineHost` body and duplicate `EngineEmit` were deleted; modules import from
  `engine-types.ts`; unused type imports removed. `engine-context.ts` is 175 lines (was 199),
  `engine-state.ts` 20, `engine.ts` 299, server total 51 files/7,018 lines (was 7,042); engine
  split 2,439 lines total. Type-only change: no runtime behavior, API shape, dependency, UI,
  shared-module or quiet paper/graphite change.
- **Type parity evidence:** temp base-vs-branch fixture extracted every old declaration from base
  `f026f6c` and compiled bidirectional `Equal` assertions against the new aliases with `tsc
  --strict --noEmit` (same backing branch types); exit 0. All 12 Ctx types, `EngineStateCtx`,
  `EngineEmit` and the other 23 `EngineHost` fields are exactly equal; `LifecycleCtx` is exactly
  equal to its old copy and still `"idle" | "error"`; the only modified field is
  `EngineHost.onConnExit` `any -> AcpConn` (narrowed, asserted). No field was lost, widened, made
  optional or renamed.
- **Review:** independent reviewer compared every old declaration from base `f026f6c` against the
  branch field by field: all 12 Ctx types, `EngineEmit`, `EngineStateCtx` and the other 23
  `EngineHost` fields match exactly (names, types, optionality); only `EngineHost.onConnExit`
  narrows `any -> AcpConn`; `LifecycleCtx.finishBrokenTurn` keeps `"idle" | "error"`; no field
  was lost, widened, made optional or renamed; no duplicate local context declarations or inline
  `ctx: {` views remain. Reviewer also confirmed server-side home, no `shared/`/`web/`/manifest
  changes and clean typecheck, engine tests (57/57) and type-parity fixture. Found three records/PR
  wording items (this review line, test-count wording in METRICS, PR commit list); all fixed in
  the follow-up commit before merge. Independent test runner reran `npm test` 215/215,
  typecheck, build, roles and `design:check` baseline (all exit 0) and confirmed the diff touches
  only `server/src/engine*.ts`/`engine.ts` and `.factory` records.
- **Checks (real output, exit 0):** `npm test` 215/215 pass, 0 skipped (engine suite 57/57);
  `npm run typecheck`, `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED;
  isolated seeded render-check (fake fx, demo + `/compact` run, free port 40839) PASSED (4 renders,
  2 reduced-motion runs); `npm run design:check` 2 findings at baseline; `git diff --check` clean;
  `core:prove`/parity not needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed
  (no behavior or user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14). The quiet paper/graphite UI from PR #54 is
  untouched.
- **Next slice:** B21 remaining slices — `ide/`/`components/fleet/` layering and `App.tsx` prop
  object.

## 2026-12-20 — B21 slice 6: `ide/` vs `components/fleet/` layering
- **Base/PR:** base `7f88d4f` (after slice 5 merge); branch
  `factory/b21-ide-fleet-layering-slice6`; PR #72; code commit `a2eae33` plus this records
  commit. Slice 6 only. `server/src/engine-types.ts`, `shared/tool-input.ts`,
  `shared/search-text.ts` and the quiet paper/graphite UI from PR #54 are untouched.
- **Mapping (base `7f88d4f`, all edges including dynamic imports):** **7 edges total** between the
  folders. `components/fleet/` -> `ide/` **4**: `components/fleet/FleetParts.tsx:13`
  `CrownMark` from `@/ide/Marks`; `components/fleet/FleetThread.tsx:13` `CrownMark` from
  `@/ide/Marks`; `components/fleet/TurnProof.tsx:4` `VerdictStamp` from `@/ide/Marks`;
  `components/fleet/TurnProof.tsx:5` lazy `import("@/ide/ProofDetail")`. `ide/` ->
  `components/fleet/` **3**: `ide/Transcript.tsx:1` `FleetThread` from `@/components/fleet/FleetThread`;
  `ide/PermissionCard.tsx:6` `DiffView` from `@/components/fleet/DiffView`;
  `ide/RunChanges.tsx:6` `DiffView` from `@/components/fleet/DiffView`.
- **Rule comparison:** `ARCHITECTURE.md` recorded `web/src` crossing layers both ways as known
  structural debt (and named `@/ide/Marks` and `@/components/fleet/*`), and
  `CODING_STANDARDS.md` names `src/ide/` as the screen layer and `src/components/` as house
  primitives. The current direction did not match one-way screen-to-component layering: 4 edges
  went from house components back into the screen layer.
- **Change:** moved the shared visual primitive `web/src/ide/Marks.tsx` to
  `web/src/components/Marks.tsx` (76 lines, byte-identical; exports `CrownMark` and
  `VerdictStamp` unchanged), updated 9 consumers to import `@/components/Marks`
  (`FleetParts`, `FleetThread`, `TurnProof`, `AppStatus`, `ChatHeader`, `ProofDetail`, `Sidebar`,
  `StartPlate`, `TopBar`) and registered `Marks` in `web/scripts/role-coverage.mjs`. After the
  fix there are **4 edges** between the folders: 3 `ide/` -> `components/fleet/` (screen uses
  house components; allowed) and 1 reverse lazy edge `TurnProof.tsx:5` -> `ide/ProofDetail`.
  `ProofDetail` stays in `ide/`: moving it out of the screen scan hides Cult UI `Expandable`
  from `npm run roles` (scratch test failed with Cult UI uncovered), and inverting it needs a
  prop/context API change. No runtime, API, dependency or visual change; the markup and classes
  are unchanged. Two follow-up options for the remaining `ProofDetail` edge are in BACKLOG B21.
- **Parity evidence:** temp base-vs-branch script compared all web module export-name sets
  (identical except the intentional `ide/Marks.tsx` -> `components/Marks.tsx` path move),
  confirmed `Marks.tsx` bytes are identical with exports `CrownMark,VerdictStamp`, confirmed
  every Marks consumer imports the same names, confirmed no `@/ide/Marks` or `./Marks` import
  remains, and printed the edge lists: base 7 -> branch 4. Exit 0.
- **Review:** independent reviewer confirmed the base map is 7 edges including the dynamic
  `TurnProof.tsx:5` import and the branch map is 4 (3 `ide/` -> `components/fleet/`, 1 reverse
  lazy edge); `Marks.tsx` rename is `R100` byte-identical with exports `CrownMark`/`VerdictStamp`,
  all 9 consumers import the same names, no old path remains, all other web module export sets
  match base, and protected paths are untouched. Reviewer also ran typecheck, roles, tests
  (215/215), design baseline and e2e (43 checks) and confirmed `ProofDetail` stays for a real
  reason. Found three records/PR wording items (duplicated PR body commit line, this review line,
  and the explicit exception wording/line count in ARCHITECTURE); all fixed in the follow-up
  commit before merge. Independent test runner reran `npm test` 215/215, typecheck, build, roles
  and `design:check` baseline (all exit 0) and confirmed the diff touches only expected web files
  and `.factory` records.
- **Checks (real output, exit 0):** `npm test` 215/215 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, demo + `/compact` run, free port 57707) PASSED (4 renders, 2
  reduced-motion runs); `npm run design:check` 2 findings at baseline; `git diff --check` clean;
  `core:prove`/parity not needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed
  (no behavior or user-visible text change).
- **Open decisions:** unchanged (D-05 to D-14). The two `ProofDetail` layering options are
  recorded in BACKLOG B21; the quiet paper/graphite UI from PR #54 is untouched.
- **Next slice:** B21 remaining slice — `App.tsx` prop object (plus the ProofDetail options if
  the owner wants that edge removed).

## 2026-12-20 — B21 slice 7: `App.tsx` 53-field prop object
- **Base/PR:** base `e311ed60d5fb816e1ecbc84279409e07f1ae556b` (after slice 6 merge); branch
  `factory/b21-app-prop-object-slice7`; PR #73; code commit `1539a15` plus records/fix commits.
  Slice 7 only. The quiet paper/graphite UI from PR #54, `Marks` move from slice 6,
  `server/src/engine-types.ts`, the shared modules and the ProofDetail follow-up are untouched.
- **Inventory (base, full 53-row table in BACKLOG B21):** `AppScreenProps` had **53 fields**: 21
  local state/setters, 22 hook outputs, 10 derived values, 0 constants. Main consumers: `state`
  (6 children), `transcript` (4), `draft`/`draftImages` (Composer), `themeMode`/`setThemeMode`
  (AppDialogs SettingsDialog), `theme` (Toaster), `hasEarlier`/`loadingEarlier`/`onLoadEarlier`
  (Transcript), `perm`/`busyPerm`/`handlePermission` (PermissionCard), `commands`/dialog flags and
  setters (AppDialogs), lifecycle handlers (Sidebar/TopBar/StartPlate/AppDialogs), run actions
  (Transcript/Composer/RightRail/AppDialogs). No prop was a constant.
- **Preference ruling:** (a) no group where every consuming child uses the fields together
  without changing leaf props or adding a context; (b) applied: `useAppTheme()` returns the typed
  bundle `AppTheme = { themeMode, setThemeMode, theme }`, and `App.tsx` only unpacked those 3
  fields to forward them to `AppScreen`. Kept `const appTheme = useAppTheme()` and passed
  `appTheme={appTheme}` (typed `appTheme: AppTheme` in `AppScreenProps`); `AppScreen` unpacks the
  bundle locally, so `AppDialogs` and `Toaster` keep their exact props. No catch-all object,
  store, dependency or type loosening.
- **Prop counts before -> after:** `AppScreenProps` **53 -> 51**; `AppScreen` passthrough props
  in `App.tsx` **53 -> 51**; leaf children unchanged: `AppDialogs` 29, `Sidebar` 13, `TopBar` 12,
  `ChatHeader` 5, `RightRail` 4, `StartPlate` 3, `Transcript` 7, `PermissionCard` 4, `Composer` 14
  (`ComposerProps`). Lines: `App.tsx` 302 -> 300, `AppScreen.tsx` 272 -> 269; web `src/` 10,909 ->
  10,904. State-view rule added to ARCHITECTURE.md.
- **Parity evidence:** temp base-vs-branch script confirmed `AppScreenProps` base=53 branch=51
  (removed `themeMode`, `theme`, `setThemeMode`; added `appTheme`), all 98 web module export-name
  sets identical, all 10 leaf child files byte-identical with the same prop counts, all 10 leaf JSX
  prop attribute sets in `AppScreen` unchanged (so no prop changed meaning or render order), and
  `App.tsx` passes `appTheme={appTheme}` once. Exit 0 (`IMPORT_EXPORT_AND_PROP_PARITY_OK`).
- **Checks (real output, exit 0):** `npm test` 215/215 pass, 0 skipped; `npm run typecheck`,
  `npm run build`, `npm run roles` pass; `npm run e2e` 43 checks PASSED; isolated seeded
  render-check (fake fx, demo + `/compact` run, free port 59777) PASSED (4 renders, 2
  reduced-motion runs); `npm run design:check` 2 findings at baseline; `git diff --check` clean;
  `core:prove`/parity not needed (no Rattle sources/mirrors changed); `CHANGELOG.md` not changed
  (no behavior or user-visible text change).
- **Review:** independent reviewer confirmed only the 7 `.factory` records plus `web/src/App.tsx`
  and `web/src/ide/AppScreen.tsx` changed; BACKLOG B21 has 53 numbered rows matching the base
  fields with no missing, duplicate or empty-consumer row, and origin counts 21 local state/setters,
  22 hook outputs, 10 derived, 0 constants; preference (b) is correct because the other hooks feed
  effects/palette/`useRunActions`, while (a) would need leaf prop changes or a context. Reviewer
  confirmed `AppScreenProps` 53 -> 51, `App.tsx` passthrough 53 -> 51, all 10 leaf files
  byte-identical with unchanged prop counts, `appTheme: AppTheme` required and unpacked locally, no
  `any`/optional widening/index signature/dependency/store/context, all 98 web export sets match
  base, and protected paths untouched. Reviewer ran typecheck, tests (215/215), build, roles,
  design baseline and e2e (43 checks); seeded render-check was parent-run. Found close-out items
  (this review line, `PROJECT_STATE.md` self-reference, `METRICS.md` base wording, PR commit list);
  all fixed in the follow-up commit before merge. Independent test runner reran `npm test` 215/215,
  typecheck, build, roles, e2e 43 and `design:check` baseline (all exit 0) and confirmed protected
  paths unchanged.
- **Open decisions:** unchanged (D-05 to D-14). Quiet paper/graphite UI from PR #54 untouched; the
  ProofDetail follow-up is left alone for the orchestrator.
- **Next item:** none for B21 core scope (slices 1-7 complete); two ProofDetail options await owner
  decision.

## 2026-12-20 — Audit wave: independent diagnostic audit (no product code)
- **Base/PR:** base `b6ce2eeca6ed74a610d89c5bf1bc0cdbe97a7af1` (B21 slice 7 merge); branch
  `factory/audit-wave-20261220`; PR #74; records/audit commit plus review-fix commit if needed.
  Only `.factory/` changed (`AUDIT-2026-12-20.md`, `BACKLOG.md`, and records); no product code, UI,
  `web/dist`, `server/src/engine-types.ts`, shared modules, ProofDetail pair or B21 state-view rule
  touched. Live daemon `:4780` untouched.
- **Why:** B01-B24 and B21 slices 1-7 are done; remaining items are blocked on owner decisions or
  ProofDetail options. The queue needed a fresh evidence-backed wave.
- **Baseline (scratch worktree at `b6ce2ee`, real output):** `npm test` 215/215 pass, 0 skipped;
  `npm run typecheck`, `npm run build` (292 ms), `npm run roles` (`role-coverage: ok`) pass;
  `npm run e2e` PASSED (43 checks); `npm run design:check` 2 findings at baseline (Geist `:9`,
  Geist Mono `:12`).
- **Method:** six read-only subagent lanes (correctness, reliability, security, phone/keyboard UX,
  test/dead-code blind spots, doc drift), each with `file:line` evidence and a proving command;
  highest-impact probes re-run by the orchestrator. UX lane used an isolated fake-fx daemon on a
  free port and real 390×844 light/dark screenshots. All scratch proofs/reports were under
  `~/Work/scratch/tmp/audit-*` and were cleaned up.
- **Findings:** full evidence in `.factory/AUDIT-2026-12-20.md`. 12 ready items B25-B36 created
  in `BACKLOG.md`, highest value first: B25 state load/save data loss; B26 orphaned fx child on
  shutdown; B27 permission resolution race during slow policy; B28 gate events out of turn order;
  B29 forged receipts / hidden shell writes; B30 FIFO/file-write/snapshot safety; B31 phone
  composer overlap; B32 modal/drawer focus and sheet reachability; B33 `.config/gh` secret and
  data permissions; B34 dropped event-log visibility and bounded lesson helper; B35 folder
  picker + stop/steer e2e blind spots; B36 fresh-checkout build page + doc drift. Proven
  below-cap findings (workspace removal latency, palette/theme/HTTP-parser/image parity test
  gaps, dead exports/registry self-check, small desktop hit targets, low doc drift) are recorded
  in the audit file. Stale `.factory` line counts (store.ts 236, store-events.ts 437,
  tokens.css 540, shell-parse.ts 240) were corrected in this PR.
- **Review:** independent reviewer confirmed only the 8 `.factory/` files changed, baseline
  numbers and key probes hold, citations match current code, BACKLOG has exactly 12 ready items
  B25-B36 with bounded goals/acceptance/done tests, and records are consistent. Found two factual
  wording cleanups (scratch cleanup tense in AUDIT, B29 probe wording) and this review line; all
  fixed in the follow-up commit before merge. Independent test runner reran `npm test` 215/215,
  typecheck, build (290 ms), roles, e2e 43 checks and `design:check` baseline (all exit 0) and
  confirmed only `.factory/` changed. Reviewer noted B29/B30/B32/B34 bundle related sub-fixes;
  each item lists ordered acceptance so future PRs can split if scope grows.
- **Open decisions:** unchanged (D-05 to D-14). Next item: B25. Two ProofDetail layering options
  remain untouched for the orchestrator/owner.

## 2026-12-20 — B25 State load/save safety
- **Base/PR:** base `4470274c0e01e2d6c5186b454a1e4efd7e948079` (audit wave merge); branch
  `factory/b25-state-safety`; PR #75; code commit `0ec8c7c` plus records commits. Server side
  only plus tests/docs; no UI, `web/dist`, live daemon `:4780`, vault, ProofDetail pair, B26+ or
  schema/API change. Quiet PR #54 UI untouched.
- **Why:** `Store.load()` caught every `readFileSync` error and treated existing unreadable state
  as empty, so the next save could overwrite the owner's valid `state.json`; `Store.saveNow()`
  swallowed write errors with no retry despite the comment claiming the next save retries.
- **Change:** `server/src/store.ts` 236 -> 267. `load()` treats only `ENOENT` as empty and rethrows
  other read errors (startup fails loudly, existing file untouched). `saveNow()` keeps a dirty
  flag, clears it only after a successful write+rename, and retries failed saves with bounded
  backoff (120 ms doubling to 2000 ms cap; unref timers). `scheduleSave()` marks dirty and keeps
  one timer. Existing corrupt-state quarantine, secret-root filtering and running->idle behavior
  unchanged. `server/test/store.test.ts` 305 -> 382 (+3 tests: unreadable state, missing state,
  blocked-tmp then unblocked automatic retry); unit suite 215 -> 218. README, AGENTS and
  CODING_STANDARDS updated for the store rule and counts.
- **Acceptance evidence:** unreadable existing `state.json` test rejects with `EACCES` and asserts
  file bytes and `0600`/`000` mode unchanged while load rejected (restored to 0600 in finally);
  missing file loads empty projects/sessions and creates no state file; blocked `state.json.tmp`
  fails once, blocker is removed, and both projects persist by automatic retry with no further
  mutation or explicit save. Focused `node --test server/test/store.test.ts`: 19/19 pass.
  Mutation proofs: reverting the load fix failed the unreadable-state test (`Missing expected
  exception`); removing `scheduleRetry()` failed the blocked-tmp test with only the first project
  persisted (exit 1). Implementer `npm test`: 218/218 with local Rattle binaries, 216 pass + 2
  skipped without binaries; typecheck, build, roles pass.
- **Review:** independent read-only reviewer safe to merge on code and tests, no must-fix code/test
  findings. It verified `Store.load()` only treats `ENOENT` as empty (all other errors rethrow
  before write/quarantine), `saveNow()` dirty/retry/timer semantics and the 3 tests with `file:line`
  evidence, scope (14 files, no protected paths) and counts. It found 3 records close-out items: the
  pending review/runner line in this log, the latest checks block in PROJECT_STATE still showing
  B21, and two unclear/old wording rows in METRICS; all fixed in the follow-up records commit
  before merge. Non-blocking notes only: `load()` does not clear a pending timer when called on an
  already-active Store (startup uses a fresh Store); a mutation during retry backoff can wait up to
  the 2000 ms cap, bounded with no state loss. No code change needed for B25.
- **Checks (real output, exit 0, independent test runner on `d61b730`):** focused
  `node --test server/test/store.test.ts` 19/19; `npm test` 218/218 pass with local Rattle
  binaries, 216 pass + 2 skipped without binaries; `npm run typecheck` pass; `npm run build` pass
  (297 ms); `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43 checks); isolated
  seeded render-check (fake fx, `/compact`, free port 57931) `render-check PASSED (product)`
  (4 renders + 2 reduced-motion runs; lowest contrast 5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at
  1440 and 9/9 at 390); `npm run design:check` 2 findings at baseline (Geist `:9`, Geist Mono
  `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; worktree clean and
  isolated daemon/temp dirs removed. Protected paths unchanged (no `web/`, `web/dist`, `main.ts`,
  live daemon, vault or ProofDetail changes).
- **Open decisions:** unchanged (D-05 to D-14); next item B26 (daemon shutdown must wait for or
  kill the fx child).

## 2026-12-20 — B26 Daemon shutdown waits for and reaps the fx child
- **Base/PR:** base `b1c7ad9d3d23ee2043a0c65ec150c92ca4d47103` (B25 merge); branch
  `factory/b26-shutdown-fx-child`; PR #76; code commit `0109696` plus records commits. Server side
  only plus tests/docs; no UI, `web/dist`, live daemon `:4780`, vault, ProofDetail pair, B04b/B06/
  B07/B22, B27 or schema/API change. PR #54 UI untouched.
- **Why:** daemon shutdown exited before the fx child was killed; a SIGTERM-ignoring child could
  survive because `AcpConn.close()` SIGKILL timer was unref'd and `shutdown()`/`dispose()` did not
  await child exit. `probeFxVersion()` also had SIGTERM-only cleanup.
- **Change:** `AcpConn.close()` in `server/src/acp.ts` 193 -> 210 returns an idempotent Promise
  resolved on child exit/error, sends SIGTERM, keeps the 1500 ms SIGKILL timer referenced, and
  clears it on exit/error. `dispose()` in `server/src/engine-lifecycle.ts` 138 -> 140 is async
  and awaits all closed connections with `Promise.allSettled`; `Engine.dispose()` in
  `server/src/engine.ts` 299 returns `Promise<void>`. `server/src/main.ts` 40 -> 45 awaits
  `engine.dispose()` before server close/exit, removes the old 1200 ms early exit timer, closes
  idle connections, and keeps a 1000 ms post-dispose fallback. `server/src/engine-fx.ts` 71 -> 91
  adds referenced SIGKILL 1500 ms after the 2500 ms SIGTERM timeout and clears both timers on
  close/error. New `server/test/daemon-shutdown.test.ts` 314 lines, 4 tests (218 -> 222 tests, 29
  test files): stubborn daemon child gone; normal daemon stop prompt; stubborn probe killed;
  normal probe reports `0.0.21-fake`. README/AGENTS/CODING_STANDARDS updated for the shutdown rule
  and counts. PR #54 UI, B27 and other scope untouched.
- **Acceptance evidence:** focused `node --test server/test/daemon-shutdown.test.ts` 4/4 pass
  (stubborn daemon ~1653 ms, normal daemon ~148 ms, probe ~4007 ms, version ~20 ms). Mutation
  proof 1: changing `await engine.dispose()` to `void engine.dispose()` failed `daemon SIGTERM
  waits for a SIGTERM-ignoring fx child to exit` with `fx child must be gone after daemon exit`
  (exit 1); restored. Mutation proof 2: removing probe SIGKILL escalation failed `probeFxVersion
  escalates to SIGKILL for a SIGTERM-ignoring executable` with `probe child must be killed within
  timeout and grace` (exit 1); restored. Implementer `npm test`: 222/222 with local Rattle
  binaries, 220 pass + 2 skipped without binaries; typecheck, build (307 ms), roles pass.
- **Review:** independent read-only reviewer safe to merge on code and tests, no must-fix
  code/test findings. It verified `AcpConn.close()` promise lifecycle/idempotence/referenced timer,
  async `dispose()` cleanup and allSettled wait, main shutdown ordering and fallback, probe
  SIGTERM->referenced SIGKILL escalation, the 4 tests and mutation proofs, scope (18 files, no
  protected paths) and all counts with `file:line` evidence. It found 3 records close-out items:
  pending review/runner text in this log, pending runner text in PROJECT_STATE, and the old render
  port row in METRICS; all fixed in the follow-up records commit before merge. Non-blocking notes
  only: a concurrent second `Engine.dispose()` resolves immediately after the first clears
  runtimes while the first promise still awaits child exits (daemon shutdown is guarded by
  `closing`); the pre-existing `server.on("error")` direct `process.exit(1)` is not on the normal
  SIGTERM/SIGINT path. No code change needed for B26.
- **Checks (real output, exit 0, independent test runner on `f6f0f65`):** focused
  `node --test server/test/daemon-shutdown.test.ts` 4/4 (stubborn daemon ~1651 ms, normal daemon
  ~122 ms, probe ~4013 ms, version ~18 ms); `npm test` 222/222 pass with local Rattle binaries,
  220 pass + 2 skipped without binaries; `npm run typecheck` pass; `npm run build` pass (320 ms);
  `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43 checks); isolated seeded
  render-check (fake fx, `/compact`, free port 43631) `render-check PASSED (product)` (4 renders
  + 2 reduced-motion runs; lowest contrast 5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and
  9/9 at 390); `npm run design:check` 2 findings at baseline (Geist `:9`, Geist Mono `:12`);
  `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; worktree clean, no
  `core/build` symlink, no orphan stubborn/fake-fx processes, isolated daemon/port/temp dirs
  removed. Live daemon `:4780` untouched (still 0.1.1). Protected paths unchanged (no `web/`,
  `web/dist`, vault, ProofDetail pair, B27 or other scope).
- **Open decisions:** unchanged (D-05 to D-14); next item B27 (approval resolution must survive
  close, cancel or reconnect during slow policy).

## 2026-12-20 — B27 Approval resolution survives close, cancel, connection exit and reconnect during slow policy
- **Base/PR:** base `425b10e6b5f90dbb1aceb796ea10ceb9d097a999` (B26 merge); branch
  `factory/b27-permission-race`; PR #77; code commit `168c5c0` plus records commits. Server side
  only plus tests/docs; no UI, `web/dist`, live daemon `:4780`, vault, ProofDetail pair, B04b/B06/
  B07/B22, B28 or schema/API change. PR #54 UI untouched.
- **Why:** `resolvePermission` deleted the waiter before awaiting `evaluatePermissionAsync` and used
  `rt.conn.respond/respondError` after the await, so a concurrent close, cancel, connection exit or
  reconnect could not see the waiter and either threw a TypeError/HTTP 500 or wrote/responded on a
  replaced connection.
- **Change:** `server/src/engine-permissions.ts` 61 -> 153 adds the one `settlePermission` guard
  (claims and deletes the waiter first, answers only a captured live/current connection, fails a
  synthetic fs tool where existing cleanup did, emits one `permission.resolved`) and
  `livePermission` (`rt.conn === conn && !conn.exited && rt.turn === turn && !turn.done`). A
  resolving waiter stays in `rt.permissions` across the policy await; captured conn/turn are
  checked again before write/response; an invalid approval settles cancelled with policy fields
  and no write; a late resolve returns `{ ok: true }` when cleanup already claimed it.
  `engine-runtime.ts` 188 -> 187 routes turn-end cleanup and connection exit through the guard
  (connection exit still leaves open-tool failure to `failOpenTools`); `engine-lifecycle.ts`
  140 -> 145 routes close and dispose through it (no persisted events after dispose);
  `engine-operations.ts` 229 -> 235 routes cancel through it. New
  `server/test/permission-race.test.ts` 218 lines, 4 tests (222 -> 226 tests, 29 -> 30 files):
  slow fake policy (marker then 0.4 s sleep) + fake fx `/fs-write`, HTTP permission route, close,
  cancel, connection exit and reconnect; each asserts HTTP 200 `{ok:true}`, no `via-fs.txt`, one
  cancelled `permission.resolved` live and persisted, and zero open waiters. Server TS 7,093 ->
  7,195 lines (51 files); engine split 2,461 -> 2,563 lines. README/AGENTS/CODING_STANDARDS text,
  counts and the settle/live-target rule updated. No schema/API/UI change.
- **Acceptance evidence:** implementer focused `node --test server/test/permission-race.test.ts`
  4/4 pass; `node --test server/test/engine.test.ts server/test/policy-events.test.ts
  server/test/engine-guards.test.ts` 64/64 pass; `npm test` 226 tests, 224 pass + 2 skipped without
  local Rattle binaries; `npm run typecheck` pass; `git diff --check` clean. Mutation proof:
  reverting all 4 modified `server/src` files to base `425b10e` failed all 4 new tests (0 pass,
  4 fail): close and connection exit failed HTTP 200 with 500 `Cannot read properties of null
  (reading 'respondError')`; cancel and reconnect failed cancelled assertion (`false !== true`;
  old path wrote `via-fs.txt` and resolved non-cancelled / answered the new connection).
- **Review:** independent read-only reviewer verdict safe to merge, no must-fix code/test or
  records findings. It verified with file:line evidence: waiter visibility across policy await
  (`engine-permissions.ts:65-75`), one atomic `settlePermission` guard and live/current/active
  `livePermission` check (`:17-56`), invalid-approval cancelled/no-write path and late-resolve
  `{ok:true}` (`:76-93`, `:135-136`), guard use in close/dispose (`engine-lifecycle.ts:66-80`,
  `:120-135`), turn-end and connection exit (`engine-runtime.ts:68-81`, `:181-184`), cancel
  (`engine-operations.ts:108-123`), normal event order/policy fields/session updates and fs-tool
  failure text preserved, dispose no persisted events, 4 route tests and assertions
  (`permission-race.test.ts:49-73`, `:118-218`), scope/protected paths, and counts (51 server
  files/7,195 lines, engine 2,563 lines, 30 test files/226 tests). Non-blocking notes only:
  expected merge/close-out placeholders (updated in the close-out records commit), reviewer did
  not independently re-run source-revert mutation proof; parent re-ran it (below). No code change.
- **Checks (real output, exit 0, independent test runner on `8a423ba`):** focused
  `node --test server/test/permission-race.test.ts` 4/4 (2.7 s); `npm test` 226/226 pass, 30 test
  files, 0 fail/skipped with local Rattle binaries (8.3 s); `npm run typecheck` pass; `npm run
  build` pass (283 ms); `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43 checks,
  49 s); isolated seeded render-check (fake fx, `/compact`, free port 55759) `render-check PASSED
  (product)` (4 renders + 2 reduced-motion runs; contrast lowest 5.08/5.24/5.41/5.81; S1-S7 0;
  A1 16/16 at 1440, inert 13/13 at 1440, inert 9/9 at 390); `npm run design:check` 2 findings at
  baseline (Geist `:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff
  --check` clean; worktree clean, no `core/build` symlink, no orphan test processes, isolated
  daemon/temp dir removed; live daemon `:4780` untouched. Parent mutation check on the final
  branch: reverted all 4 modified `server/src` files to base `425b10e` -> `node --test
  server/test/permission-race.test.ts` exit 1 with 4 failures (close/connection exit HTTP 500
  `Cannot read properties of null (reading 'respondError')`; cancel/reconnect cancelled
  `false !== true`); restored source -> 4/4 pass.
- **Open decisions:** unchanged (D-05 to D-14); next item B28 (gate events must stay in turn order).

## 2026-12-20 — B28 Gate evaluation and emission stay in turn order after a slow gate
- **Base/PR:** base `51096b7188e7bc50ade089e9d218e0540dd7b078` (B27 merge); branch
  `factory/b28-gate-order`; PR #78; code commit `28ea978` plus records commits. Server side
  only plus tests/docs; no UI, `web/dist`, live daemon `:4780`, vault, ProofDetail pair, B04b/B06/
  B07/B22, B29 or schema/API change. PR #54 UI untouched.
- **Why:** `finishBrokenTurn`/`finishTurn` emitted `turn.ended` before awaiting
  `evaluateReceiptAsync`, then emitted `gate` afterward. A later turn could start and persist its
  gate first; the reducer's last gate wins (`web/src/lib/reduce.ts:125-135`), so a slow earlier
  turn's `VERIFIED` could show after a later `NO_CHANGES` turn and proof cards followed wrong order.
- **Change:** `server/src/engine-turn.ts` 75 -> 93 adds `queueGate`, a per-session Promise queue
  owned by each Engine (`gateQueues` map in `engine-types.ts` 215 -> 218, wired through
  `engine-context.ts` 175 -> 176 and `engine.ts` 299 -> 301). `finishBrokenTurn` and `finishTurn`
  keep their synchronous cleanup and `turn.ended` emission, then enqueue classification/emission
  in turn finish order. A failed prior job does not block later jobs; queued work checks
  `isDisposed()` before classification and emission; queue entries delete when drained;
  `scheduleIdle` still runs after the turn's gate tail. Receipts, verdicts, gate result fields,
  reducer and web layer are unchanged. New `server/test/gate-order.test.ts` 130 lines, 1 test
  (226 -> 227 tests, 30 -> 31 files): fake gate sleeps 0.6 s only for receipts with `edit ` and
  writes a marker; auto-mode turn A `/fs-auto-twice` runs, test waits for turn A `turn.ended` and
  the slow-gate marker, then turn B `/compact` starts immediately; asserts live gate order A then
  B, verdicts `VERIFIED` then `NO_CHANGES`, persisted gate order A then B, `reduceEvents` proof
  cards A then B, and reduced final gate `NO_CHANGES` (turn B). Server TS 7,195 -> 7,219 lines
  (51 files); engine split 2,563 -> 2,587 lines. README/AGENTS/CODING_STANDARDS updated with the
  serialization rule and 227-test counts. No schema/API/UI change; no `.rt`/mirror change.
- **Acceptance evidence:** implementer focused `node --test server/test/gate-order.test.ts` 1/1
  pass; `node --test server/test/engine.test.ts server/test/bridge-async.test.ts
  server/test/reduce.test.ts` 73/73 pass; `npm test` 227 tests, 225 pass + 2 skipped without local
  Rattle binaries; `npm run typecheck` pass; `git diff --check` clean. Mutation proof: reverting
  all 4 modified `server/src` files to base `51096b7` failed `gate-order.test.ts` with
  `AssertionError [ERR_ASSERTION]: gate events emit in turn order` and actual gate order
  `[turnB, turnA]` instead of `[turnA, turnB]` (0 pass, 1 fail); restored source passed 1/1.
- **Review:** independent read-only reviewer verdict safe to merge, no must-fix findings. It
  verified with file:line evidence: per-session Promise queue and per-Engine `gateQueues`
  (`engine-turn.ts:7-17`, `engine.ts:54,94`, `engine-types.ts:55,111,204`, `engine-context.ts:55`),
  sync cleanup/`turn.ended` preserved and queue wraps classification/emission/session update/
  compaction (`engine-turn.ts:39-53`, `:77-92`), prior failures swallowed and map cleaned after
  drain (`:12`, `:15-16`), disposal guards before classification and emission (`:40,43`, `:78,81`),
  `scheduleIdle` after gate tail (`:93`), receipts/verdicts/gate fields/reducer unchanged, test
  scenario and assertions (`gate-order.test.ts:1-130`), scope/protected paths clean, and counts
  (51 files/7,219 lines, engine 2,587 total/2,286 module lines, 31 test files/227 tests).
  Non-blocking notes only: expected pending close-out placeholders (fixed in this close-out
  commit), reviewer did not independently re-run mutation proof; parent re-ran it below. No code
  change.
- **Checks (real output, exit 0, independent test runner on `a5c5bb2`):** focused
  `node --test server/test/gate-order.test.ts` 1/1 (0.7 s); `npm test` 227/227 pass, 31 test
  files, 0 fail/skipped with local Rattle binaries (8.3 s); `npm run typecheck` pass; `npm run
  build` pass (288 ms); `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43 checks);
  isolated seeded render-check (fake fx, `/compact`, free port 59037) `render-check PASSED
  (product)` (4 renders + 2 reduced-motion runs; contrast lowest 5.08/5.24/5.41/5.81; S1-S7 0;
  A1 16/16 at 1440, inert 13/13 at 1440, inert 9/9 at 390); `npm run design:check` 2 findings at
  baseline (Geist `:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff
  --check` clean; worktree clean, no `core/build` symlink, no orphan test processes, isolated
  daemon/temp dir removed; live daemon `:4780` untouched (0.1.1). Parent mutation check on the
  final branch: reverted all 4 modified `server/src` files to base `51096b7` -> `node --test
  server/test/gate-order.test.ts` exit 1 with `AssertionError [ERR_ASSERTION]: gate events emit
  in turn order` and reversed actual gate order `[turnB, turnA]` versus expected `[turnA, turnB]`;
  restored source -> 1/1 pass.
- **Open decisions:** unchanged (D-05 to D-14); next item B29 (forged receipt fields and hidden
  shell writes can fake or hide proof).

## 2026-12-20 — B29 Forged receipt fields and hidden shell writes cannot fake or hide proof
- **Base/PR:** base `b00de6af7e181d29e17361e7f41ad15d611b811b` (B28 merge); branch
  `factory/b29-proof-integrity`; PR #79; code commit `796942e` plus records commits. Server side,
  tests, fake-fx fixture, e2e expectation and docs only; no UI, `web/dist`, live daemon `:4780`,
  vault, ProofDetail pair, B04b/B06/B07/B22, B30 or schema/API change. PR #54 UI untouched.
- **Why:** raw ACP `kind` was copied and written raw into the receipt, so a newline in kind
  injected a passing check line and `classifyTS` returned `VERIFIED` with `turn.checks: []`.
  `commandVerdict` returned `other` for `|`/`||` before scanning segments, so pipeline/`||`
  writes were hidden from `isMutatingCommand`. Arbitrary scripts and inline interpreter bodies
  (for example `python3 -c`/`node -e`) counted as checks, so a write-capable inline command
  could count as a passing check.
- **Change:** `server/src/gate.ts` 187 -> 214 adds `receiptToken`/`receiptCommand` percent
  escaping for every receipt field (whitespace, controls and `%` encoded; ordinary v1 receipts
  stay byte-identical for normal values). `server/src/tools.ts` 221 -> 239 adds
  `sanitizeToolKind` (known ACP kinds, malformed/unknown become `other`) and `sanitizeToolName`
  (one safe token); `server/src/engine-tool-update.ts` 85 -> 87 and
  `server/src/engine-request.ts` 213 -> 215 validate/sanitize incoming fields.
  `server/src/shell-verdict.ts` 250 -> 247 scans every pipeline/`||` segment and redirect for
  mutation while suppressing verify (never sets `sawVerify` for those forms), and stops trusting
  arbitrary script paths. `server/src/shell-verifiers.ts` 279 -> 338 keeps known verifiers
  (`node --test`, `python3 -m pytest`/known modules, `mix test`, existing tools), rejects
  arbitrary scripts and inline interpreter bodies, and marks write-capable inline bodies as
  mutations (harmless inline bodies are other). `server/src/shell-vocab.ts` comment updated.
  Tests: `server/test/gate.test.ts` 95 -> 128 (+2 tests: normal v1 receipts + escaping, malicious
  fields cannot inject a check/verdict), `server/test/tools.test.ts` 461 -> 540 (+3 tests:
  pipeline/`||` probes, inline/scripts vs known verifiers, kind/name sanitization),
  `server/test/tool-honesty.test.ts` 250 -> 268 (+1 fake-fx `/forged-kind` integration test).
  `server/test/fixtures/fake-fx.mjs` checks now use `node --test` and add `/forged-kind`;
  `server/test/engine.test.ts` and `web/scripts/e2e.mjs` expectations follow. Unit tests
  227 -> 233 (31 files unchanged); server TS 7,219 -> 7,324 lines (51 files); engine split
  2,587 -> 2,591 lines (2,290 module lines); shell classifier 1,054 lines across 6 files.
  README/AGENTS/CODING_STANDARDS/GLOSSARY updated. No `.rt` change; Rattle parser contract
  unchanged.
- **Acceptance evidence:** focused `node --test server/test/tools.test.ts
  server/test/gate.test.ts server/test/tool-honesty.test.ts server/test/gate-core.test.ts`
  41/41 pass; `npm test` 233/233 pass with local Rattle binaries (8.3 s), and 231 pass + 2
  skipped without binaries (8.3 s). `npm run typecheck` pass; `npm run build` pass (289 ms);
  `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43 checks); isolated seeded
  render-check (fake fx, `/compact`, free port 43769) `render-check PASSED (product)` (4 renders
  + 2 reduced-motion runs; contrast lowest 5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and
  9/9 at 390); `npm run design:check` 2 findings at baseline (Geist `:9`, Geist Mono `:12`);
  `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean. Mutation proof
  (temporary source reverts, restored after): M1 revert gate escaping -> gate tests 0 pass/2
  fail (normal escaping and malicious receipt tests); M2 revert gate+engine sanitization ->
  `/forged-kind` integration test 0/1 (failed); M3 revert kind/name sanitizers to pass-through
  -> tools sanitization + `/forged-kind` 0 pass/2 fail; M4 revert shell-verdict pipeline/script
  change -> pipeline and inline tests 0 pass/2 fail (3 tests run); M5 revert shell-verifiers
  inline change -> inline test 0 pass/1 fail (pipeline passed); restored source 5/5 pass.
- **Review:** independent read-only reviewer verdict safe to merge, no must-fix findings. It
  verified with file:line evidence: receipt token/command escaping and safe parse
  (`gate.ts:8-49`, `gate.test.ts:97-128`), ACP kind/name validation and ingestion use
  (`tools.ts:71-87`, `engine-tool-update.ts:20-21`, `engine-request.ts:34-35`,
  `tools.test.ts:292-303`, `tool-honesty.test.ts:253-268`), pipeline/`||` mutation scan and
  verify suppression (`shell-verdict.ts:198-236`, `tools.test.ts:238-266`), arbitrary/inline
  classification and known verifiers (`shell-verdict.ts:15-29,193-194`,
  `shell-verifiers.ts:136-191`, `tools.test.ts:268-290`), fake-fx/e2e update to `node --test`,
  protected paths untouched, `.rt` unchanged and parity held, and counts (233 tests, 31 files,
  51 server files/7,324 lines, engine 2,591 total/2,290 module, shell 1,054 across 6 files).
  Direct probes confirmed forged kind => 0 check lines/0 checks/NEEDS_CHECK and plain redirect +
  all three pipeline/`||` probes => mutation, not verify. Non-blocking notes only: temporary
  untracked `core/build` symlink, pending-review placeholder, duplicate `node -e` rejection entry;
  reviewer did not independently re-run source-revert mutation proof; parent re-ran it above.
  No code change. Independent test runner on `146da0f` ran the full set: `npm test` 233/233
  pass, focused 41/41, typecheck, build (286 ms), roles, e2e 43/43, seeded render-check on free
  port 45851 `render-check PASSED (product)` (4 renders + 2 reduced-motion runs, contrast
  5.08/5.24/5.41/5.81, S1-S7 0, A1 16/16 at 1440 and 9/9 at 390), design:check baseline 2,
  `npm audit` 0; no tracked changes, no leftover daemon/temp, live daemon `:4780` untouched
  (still 0.1.1).
- **Open decisions:** unchanged (D-05 to D-14); next item B30 (workspace file I/O must reject
  FIFOs, write atomically, and snapshot the executed edit).
## 2026-12-20 — B30 Workspace file I/O rejects FIFOs, writes atomically, snapshots executed edits

- **Base/PR:** base main `6fcd4ce5d4000316535aba924ac3ac11bb4fa491` (after B29 merge); branch
  `factory/b30-file-io`; PR #80 merged as `9a4fbf8318bc4c83afed6def5cc2e1d4eb9eb0c4`; commits `d212f50`, `b4205e0`, `d4617ce` (merge-hash closeout in the follow-up records PR).
- **Why:** Blocking `openSync` before `isFile()` froze the daemon on a FIFO (preview/ACP
  read/write pre-read); in-place truncate+write could destroy files >2 MB on ENOSPC/crash;
  preview-time snapshots left restore entries after denied writes and restored stale bytes if
  the file changed while the card was pending.
- **Change:** `server/src/util.ts` `openReadFileNoFollow` opens with `O_NONBLOCK` (where
  available) and rejects non-regular files with status 400 `Not a regular file` before any
  read. `server/src/engine-writes.ts` `performFsWrite` writes a same-directory exclusive temp
  file (`.stolos-write-<pid>-<uid>.tmp`), preserves the mode (`fchmod`), fsyncs, checks same
  dev/ino (or absence for new files) before an atomic rename, cleans the temp on any failure,
  and records no snapshot or edit when the write fails; the original bytes stay intact,
  including files over 2 MB. Preview-time snapshot callbacks were removed from
  `engine-request.ts`/`engine-tool-update.ts`; approval-gated write snapshots are taken from
  bytes read at approval (`engine-permissions.ts`, only for allowed mutation tools, before the
  engine is answered), refreshed from fresh bytes immediately before an actual fs write under
  the same snapshot id (`snapshotKeys` is now key -> snapshot id), and discarded for denied and
  no-op edits via `Store.deleteSnapshot`/`deleteSnapshotFile`. Dead `recordSnapshot` context
  wiring was removed. Product docs updated (README, AGENTS, CODING_STANDARDS, GLOSSARY,
  ADR 0005).
- **Tests:** +8 (233 -> 241 tests, 31 files). `server/test/file-race.test.ts` +5: FIFO preview
  via child `readProjectFile`, FIFO ACP `fs/read_text_file` via child mock connection, FIFO
  `performFsWrite`, failed 3 MB write with injected short write + `ENOSPC` keeps original bytes
  (length check + `Buffer.equals`, no Buffer `deepEqual`) and leaves no temp/snapshot/edit, and
  atomic overwrite keeps mode `0600` and replaces the inode. `server/test/engine.test.ts` +3:
  no-op tool write keeps no snapshot, rejected tool write leaves no snapshot or restore point,
  and a pending `/snapshot-write` changed externally from `v1` to `v2-external` while waiting
  snapshots `v2-external` read at execution. Existing small Buffer `deepEqual` assertions in
  `engine.test.ts` changed to length + `Buffer.equals`.
- **Mutation proof:** safe one-mutation-at-a-time script restoring all edited files in
  `try/finally` (and a `SIGTERM` restore rule in `QUALITY_STANDARDS.md`): M1 remove `O_NONBLOCK`
  -> FIFO tests time out (spawn ETIMEDOUT); M2a insert target truncate before the temp write ->
  failed-large-write test fails (original bytes not intact); M2b copy+unlink instead of rename
  -> atomic-overwrite test fails (inode unchanged); M3 snapshot even when denied -> rejected
  write test fails (1 snapshot, expected 0); M4 skip no-op discard -> no-op test fails
  (1 snapshot, expected 0); M5 preview-time snapshot + no refresh -> pending-write test fails
  (v1 saved before approval). Restored tree passed all targeted tests. During the first M2a
  attempt a 3 MB Buffer `deepEqual` diff exhausted host memory; the test now checks length and
  `Buffer.equals`, and `.factory/QUALITY_STANDARDS.md` records the rule against Buffer
  `deepEqual`/`deepStrictEqual` and for safe mutation scripts.
- **Owner decisions:** attached `stolos-owner-decisions.md` (Cayleb: "use your defaults",
  2026-12-20 09:56 ET) applied: D-05 to D-14, B21 ProofDetail Option 2, wider shared layer stay
  and below-the-cap dead exports marked resolved in `.factory/DECISIONS.md` (Cayleb can
  overrule); B04b, B06, B07 and B22 marked `ready`; B21 notes Option 2 chosen, implementation
  ready. No decision item was implemented here.
- **Checks (branch, real output, exit 0):** `npm test` 241 tests, 241 pass, 0 fail, 0 skipped
  (local Rattle binaries symlinked temporarily, removed before commit); `npm run typecheck`
  pass; `npm run build` pass; `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED (43
  checks); isolated seeded render-check (fake fx, `/compact`, free port 35329)
  `render-check PASSED (product)` (4 renders + 2 reduced-motion runs; contrast lowest
  5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and 9/9 at 390); `npm run design:check` 2
  findings at baseline (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit
  --audit-level=high` 0 vulnerabilities; `git diff --check` clean. Live daemon `:4780`,
  `web/dist` and vault untouched; host stable during final checks.
- **Review:** first independent read-only reviewer found no code must-fix; must-fix items were
  stale ADR 0005 snapshot wording, an extra blank line at EOF in `file-race.test.ts`, a missing
  explicit length check before `Buffer.equals`, and incomplete records/placeholders. Fixed:
  ADR 0005 updated to approval/execution-time snapshots and no snapshot for denied/failed fs
  writes/no-op edits; `CODING_STANDARDS.md` wording aligned; blank line removed; length check
  added; records updated in this PR (merge hash in follow-up closeout). Non-blocking notes:
  `previewForTool` still accepts an unused `onBefore` parameter; auto-mode tool edits without a
  Stolos permission request no longer get snapshots (matches B30 scope).
- **Open decisions:** none open; D-05 to D-14 resolved from Cayleb's "use your defaults".
- **Next item:** B31 — Phone running composer controls must not overlap at 390 px
  (`web/src/ide/Composer.tsx:247-284`, Stop overlaps the model button by 34 px while running).

## 2026-12-20 — B31 Phone running composer controls must not overlap

- **Base/PR:** base main `898af1ad09afa5bf981cf849c12a3c1ae42a3f36` (B30 closeout merge); branch
  `factory/b31-phone-composer`; PR #82 merged as `71e1606512bd8895a5a37f20f02d7a2dc37391e8`; commits `13d67aa`, `f3cf821`, `2b2eb63` (merge-hash closeout in the follow-up records PR).
- **Why:** at 390×844 while a run was active, Stop painted over the model/mode button (audit:
  model `67..235`, Stop `201..269`, 33.9 px overlap; `elementFromPoint(200..240, 803)` returned
  Stop). The left tool row and right Stop/Steer group did not share width or shrink, so a phone
  user lost the model control and could tap Stop by mistake.
- **Change:** `web/src/ide/Composer.tsx` (291 -> 297 lines) adds phone-only (`max-sm:`) layout:
  `PromptInputFooter` gets `min-w-0`, `PromptInputTools` gets `min-w-0 flex-1`, the right
  Stop/Steer group gets `shrink-0`, the model button can shrink (`max-sm:shrink`) and its label
  truncates (`truncate`, shown as `codex / …`), and attach/model/Stop/Steer get `max-sm:h-11
  max-sm:min-w-11` 44 px targets. Stop is not shrunk, the model control stays clickable, and
  desktop (`>=sm`) classes are unchanged. No new deps, tokens, motion values or components.
- **Measured (390×844, running and pending-approval):** before model `67..235` (168×32), Stop
  `201..269` (69×32), Steer `277..361` (84×32), model/Stop overlap `33.9×32` px. After model
  `81..181` (100×44), Stop `189..265` (77×44), Steer `273..361` (88×44), overlap `0` px, 8 px
  gaps, model/Stop/Steer 9/9 sampled hit points self. At 360 px after: model `81..151` (70×44),
  Stop `159..235` (77×44), Steer `243..331` (88×44), 0 overlap.
- **Tests:** `web/scripts/e2e.mjs` (737 -> 842 lines) adds 5 checks (+5, e2e 43 -> 48): measured
  browser checks at 390×844 in light (Day Press) and dark (Night Press) for running (`/stuck`)
  and pending-approval states, plus 360 px light for both. Each checks controls ≥44×44 and inside
  the viewport, model/Stop/Steer hit boxes do not intersect, nine sampled `elementFromPoint`
  points per control resolve to the right control, trial clicks on Stop/Steer pass, a real model
  click opens the palette, and pending/stuck sessions are cleaned up. Saves screenshots to
  git-ignored `web/.shots/b31-{running,pending}-390-{light,dark}.png`; all four were reviewed:
  truncated model label, Stop and Steer side by side with clear gaps, pending approval card above
  the unchanged composer. Unit tests unchanged (241, 31 files); web `src/` 10,904 -> 10,910.
- **Checks (branch, real output, exit 0):** implementer and independent test runner ran:
  `npm test` 241 tests, 241 pass, 0 fail, 0 skipped with proved binaries (239 pass + 2 skipped
  without); `npm run typecheck` pass; `npm run build` pass (270 ms); `npm run roles`
  `role-coverage: ok`; `npm run e2e` PASSED 48 checks; isolated seeded render-check (fake fx,
  `/compact`, free port 34605) `render-check PASSED (product)` (4 renders + 2 reduced-motion
  runs; contrast lowest 5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and 9/9 at 390);
  `npm run design:check` 2 findings at baseline (Geist `web/src/index.css:9`, Geist Mono `:12`);
  `npm --prefix web audit --audit-level=high` 0 vulnerabilities; `git diff --check` clean.
- **Review:** independent read-only reviewer verdict safe to merge, no must-fix. Evidence:
  `Composer.tsx:246-286` width sharing/truncation/44 px phone targets and unchanged desktop;
  `web/scripts/e2e.mjs:676-780` real deterministic measured checks with hit sampling, trial
  clicks, palette open and cleanup; screenshots looked correct; no new deps or Buffer
  `deepEqual`. Non-blocking notes: Stop/Steer checked with trial clicks plus hit tests (not
  activation, to avoid cancelling the run); 360 px is measured in light only.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B32 — Modal dialogs and phone sheets must contain focus and keep content
  reachable (Base UI `DialogContent` keeps background controls focusable and lacks
  `aria-modal`/inert root; `FocusSheet` leaves focus on the trigger and its 62% snap hides
  content).

## 2026-12-20 — B32 Modal dialogs and phone sheets contain focus and keep content reachable

- **Base/PR:** base main `8f41c238bb0ef37acc1a947502f5836ce3511563` (B31 closeout merge); branch
  `factory/b32-modal-focus`; PR #84 merged as `5a5bb46b487d95853c064fb8843ce46ecc998b93`;
  commits `b660094`, `86e25a5` (merge-hash closeout in the follow-up records PR).
- **Why:** at 390×844 open dialogs and the phone Sessions drawer let keyboard focus leave the
  modal into background controls and lacked `aria-modal`/inert; the 62% FocusSheet snap clipped
  its scroll body so wheel and touch could not reach expanded Proof or long Files content; and
  the dialog close control was only 16×16.
- **Change:** new `web/src/lib/modal-focus.ts` (164 lines) saves the opener, moves focus inside
  on open, traps Tab/Shift+Tab and stray focus, marks `#root` `inert` + `aria-hidden="true"`
  while open, restores both on close, and returns focus to the opener or remaining top layer.
  `web/src/components/ui/dialog.tsx` (132 -> 157 lines) applies it to shared `DialogContent`,
  adds `aria-modal="true"`, and makes the close control 36×36 (`size-9`, centered around the
  same 16 px X, `aria-label="Close"`). `web/src/chrome/FocusSheet.tsx` (119 -> 143 lines)
  applies the same layer to the phone Vaul drawer with `role="dialog"`/`aria-modal="true"` and
  trigger/open-focus restore; sizes the sheet body with
  `calc(96dvh - var(--snap-point-height, 0px))`; removes the scrollport `pb-24` so `h-full`
  bodies (Sessions) keep the full visible height; and marks the scroll body `data-vaul-no-drag`
  + `touch-pan-y` so wheel/touch scroll while handle drag still changes snaps. Desktop
  `MorphingDialog` is unchanged; no new dependency and no server change. Web `src/` 10,910 ->
  11,123 lines; unit tests unchanged (241, 31 files); server lines unchanged.
- **Measured (390×844):** before -> after. Settings: focus entered Appearance, 10 Tabs reached
  `Close → span/body → Sessions`; after Tab/Shift+Tab cycles stay inside
  (`Appearance → tabpanel → System → Paper → Night → Close → Appearance`), `aria-modal` null ->
  true, root `inert` false -> true, root `aria-hidden` null -> true (restored on close), close
  16×16 -> 36×36, focus returns to Settings trigger on Escape/Close. Palette: before after Close
  focus went `span → body → Sessions → Open command palette`; after cycles stay inside
  `input ↔ Close`, `aria-modal` true, root inert/aria-hidden, close 36×36, focus returns to the
  palette trigger. Sessions drawer: before focus stayed on the trigger and 12+ Tabs hit
  background controls before Close; after focus enters Close, 14 Tab/Shift+Tab cycles stay
  inside, `aria-modal` true, root inert/aria-hidden, close 36×36, focus returns to Sessions
  trigger. Sheet scroll: before drawer `y=354..1165`, scroll body `clientHeight=scrollHeight=791`
  (range 0), wheel `scrollTop=0`, expanded Proof bottom line `y=958..998` outside 844; after
  visible inner sheet body 472 px (`y=373..845`), Proof scroll range max 278, wheel and touch
  both reach `scrollTop=278`, bottom line visible at `y=680..720`; long Files inner scroll range
  max 1260, wheel/touch both move it (top 467/822 in probe); handle drag moves drawer top
  `354.5 -> 33.8` at full snap and back `354.5`. `New run` button `y=533.5..569.5`, x `12..378`
  (366×36), fully inside its clip at open.
- **Tests:** `web/scripts/e2e.mjs` (842 -> 1175 lines) adds 6 checks (e2e 48 -> 54, existing 48
  intact): repeated Tab/Shift+Tab containment for Settings (12/12), Palette (8/8) and Sessions
  drawer (14/14); `aria-modal`, root inert/aria-hidden open and root restored after close; focus
  enters and returns to trigger; dialog close hit box >=24×24; 62% snap expanded Proof and long
  Files wheel+touch reachability without handle drag; handle drag between 62% and full snaps;
  `New run` fully visible/hit-testable at drawer open. Fixture adds 45 long files under
  `src/long`; no Buffer `deepEqual` and no large-file truncation.
- **Checks (final branch, real output, exit 0):** `npm test` 241 tests, 241 pass, 0 fail,
  0 skipped with proved binaries (239 pass + 2 skipped without); `npm run typecheck` pass;
  `npm run build` pass; `npm run roles` `role-coverage: ok`; `node web/scripts/e2e.mjs` PASSED
  54 checks; isolated seeded render-check (fake fx, `/compact`, free port 34785)
  `render-check PASSED (product)` (4 renders + 2 reduced-motion runs; contrast lows
  5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and 9/9 at 390); `npm run design:check`
  2 findings at baseline (Geist `web/src/index.css:9`, Geist Mono `:12`);
  `npm --prefix web audit --audit-level=high` 0 vulnerabilities; `git diff --check` clean; live
  daemon `:4780` untouched and still v0.1.1.
- **Review:** first independent reviewer MUST FIX: `pb-24` on the new FocusSheet scrollport
  shrank `h-full` bodies, clipping the Sessions `New run` button by 18 px at open
  (`FocusSheet.tsx:109-118`); fixed by removing `pb-24` and adding the `New run` visibility and
  root-inert-restoration e2e assertions (`e2e.mjs:919-924,960-987`). Fresh independent reviewer
  re-reviewed the final diff and verdict SAFE TO MERGE, no must-fix. Evidence: `modal-focus.ts`
  layer stack/inert/restore; `dialog.tsx:45-55,71-79` focus layer, `aria-modal`, 36×36 close
  centered on same icon; `FocusSheet.tsx:88-119` role/aria-modal/opener/snap-sized body/no-drag
  scroll body; all existing e2e checks intact; no new deps or unrelated changes. Non-blocking
  notes: e2e asserts root inert rather than directly clicking background; crossing the 768 px
  breakpoint while a drawer is open skips focus restore because the phone trigger unmounts.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B33 — Local secrets and data files need tighter boundaries (the secret guard
  misses `.config/gh`, so an ACP read or preview can expose a GitHub OAuth token, and local
  data files are created world-readable).

## 2026-12-20 — B33 Local secrets and data files need tighter boundaries

- **Base/PR:** base main `aa59ccbc51cf2e3d640bbac500bc32f2fbdcc8dd` (B32 closeout merge); branch
  `factory/b33-secrets-data`; PR #86 merged as `e9e0d4a5dc68f3a4ba7323ce78afc7584b695eee`;
  commits `f5a4421`, `8c36be2` (merge-hash closeout in the follow-up records PR).
- **Why:** `.config/gh/hosts.yml` and root `.config/gh` were not secret, so previews leaked
  `oauth_token`, and ACP read/write plus snapshots could touch the GitHub CLI token store. Under
  umask 022 the data dir was 0755 and state/log/compaction/snapshot files were 0644, readable by
  other local users.
- **Change:** `server/src/util.ts` (215 -> 256 lines) adds a case-insensitive `.config/gh` path
  sequence guard to `isSecretWorkspaceRoot` and `isSecretWorkspacePath` (root and path, lexical
  and resolved; all files under `.config/gh` blocked; normal `gh/notes.txt`,
  `.config/other/foo.yml`, `config/gh/hosts.yml` unchanged), plus `ensurePrivateDir` (mkdir 0700
  and best-effort chmod), `writePrivateFileSync` and `appendPrivateFileSync` (mode 0600 plus
  best-effort chmod). `store.ts` (271 -> 276) uses `ensurePrivateDir` for the data dir and
  `writePrivateFileSync` for state/temp, tightening the final state to 0600; `store-events.ts`
  (437 -> 444) ensures `sessions` 0700 and session log/compaction temp/final 0600;
  `store-snapshots.ts` (91 -> 100) ensures data/snapshots/session dirs 0700 and snapshot
  temp/final 0600; `engine-connection.ts` (137 -> 140) ensures `logs` 0700 and pre-creates/tightens
  the fx log 0600, appending through the private helper. Existing data dir 0755 is tightened on
  Store open in try/catch so a chmod permission error does not fail startup. No new dependency,
  no web/route/server-schema change, workspace file writes untouched. Server TS 7,435 -> 7,500
  lines (51 files); web `src/` unchanged (11,123).
- **Measured before -> after:** `isSecretWorkspacePath(root, root/.config/gh/hosts.yml)` false ->
  true; `.config/gh/config.yml` false -> true; normal `.config/other/foo.yml` and `gh/notes.txt`
  stay false; `isSecretWorkspaceRoot(root/.config/gh)` false -> true; child
  `.config/gh/nested` false -> true. Preview of a write to `.config/gh/hosts.yml`: before
  returned a diff containing `oauth_token: gho_example` and called `onBefore`; after returns
  null and does not call `onBefore`. Search: 0 `.config/gh` hits (hidden-dir skip already masked
  it; the path guard is covered by direct/root/preview/ACP tests). ACP read/write: before
  `/read-gh` returned `read`; after `blocked`, secret file unchanged, permission payload has no
  diff or token, no snapshot created, restore refused. Modes under umask 022: existing 0755 data
  dir 755 -> 700 on open; new data dir 755 -> 700; `sessions`, `snapshots`, snapshot-session and
  `logs` dirs 755 -> 700; state, session log, compacted log, snapshot and fx log 644 -> 600; stale
  0644 session log tightened to 600 on append.
- **Tests:** +4 unit tests (241 -> 245, 31 -> 32 files): new `server/test/private-data.test.ts`
  (115 lines) covers modes under umask 022, existing 0755 dir tighten, compacted/stale log,
  snapshots, fx log, and chmod permission error startup; `server/test/tools.test.ts` adds
  `.config/gh` path blocked/readable cases; `server/test/store.test.ts` adds `.config/gh` root
  add/load/read refusal; `server/test/diff.test.ts` adds preview null/no `onBefore`; new
  `server/test/engine.test.ts` test covers ACP read/write refusal, no token leak, no snapshot and
  restore refusal with fake-fx `/read-gh`, `/fs-write-gh`, `/write-gh`; `search.test.ts` guards
  no `.config/gh` search hit. No Buffer `deepEqual`, no large-file truncation. Mutation proof:
  reverting `SECRET_SEQUENCES` failed 4 tests; reverting private-mode helpers failed
  `private-data.test.ts`; restored and reran green.
- **Checks (final branch, real output, exit 0):** `npm test` 245 tests, 245 pass, 0 fail,
  0 skipped with proved binaries (243 pass + 2 skipped without); `npm run typecheck` pass;
  `npm run build` pass; `npm run roles` `role-coverage: ok`; `node web/scripts/e2e.mjs` PASSED
  54 checks; isolated seeded render-check (fake fx, `/compact`, free port 44135)
  `render-check PASSED (product)` (4 renders + 2 reduced-motion runs; contrast lows
  5.08/5.24/5.41/5.81; S1-S7 0; first-fold Q1-Q5 in view at 1440 and 390; inert controls 14/14
  at 1440 and 8/8 at 390; A1 17/17 at 1440); `npm run design:check`
  2 findings at baseline (Geist `web/src/index.css:9`, Geist Mono `:12`);
  `npm --prefix web audit --audit-level=high` 0 vulnerabilities; `git diff --check` clean; live
  daemon `:4780` untouched and still v0.1.1.
- **Review:** independent read-only reviewer verdict SAFE TO MERGE, no must-fix. Evidence:
  `util.ts:130-143,169-183` path-sequence guard and root/path use; `util.ts:197-227` private
  helpers; `store.ts:28,81-90`, `store-events.ts:172,198,241-246`,
  `store-snapshots.ts:18-32`, `engine-connection.ts:35-44` modes; shared guards used by preview,
  search, file list/read, ACP read/write, writes and snapshots; tests cover secret/preview/
  ACP/snapshot/root and modes/permission startup; no weakened existing tests or unrelated scope.
  Non-blocking notes: search already skips hidden dirs so its assertion alone would not fail on
  guard revert (other secret tests do); `Store.saveSnapshot` still accepts an arbitrary secret
  path record while engine snapshot/restore refuses it (B30 restore test seeds such a record).
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B34 — Dropped event logs must be visible and the lesson helper must be bounded
  (`appendEvent` swallows write failures while live UI shows unpersisted events; `addLesson`
  uses SIGTERM-only timeout and unbounded output).

## 2026-12-20 — B34 Dropped event logs must be visible and the lesson helper must be bounded

- **Base/PR:** base main `e3cfe23174bf22e459b0663963f6e79938da8c3c` (B33 closeout merge); branch
  `factory/b34-event-log-lessons`; PR #88 merged as `e3936cc31425b42777e511ac669e68ea6abee629`;
  commits `b5c9f81`, `40c53ba` (merge-hash closeout in the follow-up records PR).
- **Why:** `appendEvent()` caught every write error, wrote stderr only and returned success while
  `Engine.emit()` still broadcast live, so prompts/tool output/proof could vanish on reload with
  no warning. `addLesson()` used Node's SIGTERM-only spawn timeout and accumulated stdout+stderr
  with no cap, so a stubborn or noisy Python helper could hang `/api/lessons` and `/retro` and
  grow daemon memory.
- **Change:** `server/src/store-events.ts` (444 -> 476 lines) returns structured
  `{ ok, droppedEvents, transition, error }` from `appendEvent`, adds `logStatus()` and tracks
  dropped count plus last error; a successful append clears the failure state and reports
  `transition: "recovered"` with the missed count, while an append without a session does not
  clear it. `store.ts` (276 -> 282) passes the result through and adds `Store.logStatus()`.
  `engine-events.ts` (105 -> 133) keeps broadcasting live events; on the first failure of an
  episode it emits one non-persisted warning `notice` (`tone: "warn"`, bounded error detail);
  repeated failures do not flood. On recovery it persists and broadcasts a warning notice with
  the missed count; if that recovery notice append fails, it falls back to a live warning and
  does not show a false recovery notice. `engine-state.ts` (20 -> 21) and `server.ts`
  (270 -> 271) expose `logs: { incomplete, droppedEvents, error }` in `/api/state` and
  `/api/health`. `server/src/fleet.ts` (83 -> 172) runs the lesson helper with an explicit 15 s
  timeout, SIGTERM then SIGKILL after 100 ms, a shared 1 MB stdout+stderr cap, a 250 ms
  hard-close safety net, and a bounded failure result (<=500 chars); timeout/overflow kill the
  child and no Node spawn `timeout` option is used. Optional test bounds keep automated tests
  short. No new dependency, no web/route/schema change, workspace behavior untouched. Server TS
  7,500 -> 7,657 lines (51 files); engine split 2,689 -> 2,718 total (2,446 module); web `src/`
  unchanged (11,123).
- **Measured before -> after:** blocking the `sessions` path and emitting two events left live
  events visible but persisted none before; after, live events still show, one live warning
  `notice` appears (text <=400 chars), `/api/health` and `/api/state` report `logs.incomplete:
  true`, `droppedEvents: 2` and a non-empty error, and disk lacks both dropped events. After
  restoring the path, the next emit persists, the flag clears to `{ incomplete: false,
  droppedEvents: 0, error: null }`, and a persisted recovery notice reports `2 earlier events
  were not saved`. Default stubborn helper (ignores SIGTERM, sleeps) resolved in 15,120 ms with
  `{ ok: false, output: "lesson helper timed out after 15000ms" }` and child alive false. Noisy
  helper writing 1400 bytes over the 1024-byte test cap resolved with `{ ok: false, output:
  "lesson helper output exceeded 1024 bytes" }` in under 1.5 s and child alive false; production
  cap is 1,048,576 bytes and final output stays <=500 chars.
- **Tests:** +4 unit tests (245 -> 249, 32 -> 34 files): new `server/test/event-log-health.test.ts`
  (99 lines) covers the full failure/recovery signal, health/state flags, live warning, disk
  contents and persisted recovery notice; new `server/test/lesson-helper.test.ts` (99 lines)
  covers default bounds, stubborn timeout/SIGKILL/no child, noisy overflow/cap/no child; existing
  lesson and event tests pass. Mutation proof: reverting failure-state reset failed the event-log
  test 1/1; delaying timeout +3000 ms failed stubborn test 1/3; removing output cap failed noisy
  test 1/3; downgrading SIGKILL to SIGTERM failed both helper termination tests 2/3; all restored
  and new tests green 4/4. No Buffer `deepEqual`, no large-file truncation.
- **Checks (final branch, real output, exit 0):** `npm test` 249 tests, 249 pass, 0 fail, 0
  skipped with proved binaries (247 pass + 2 skipped without); `npm run typecheck` pass;
  `npm run build` pass (existing >500 kB chunk warning only); `npm run roles` `role-coverage: ok`;
  `node web/scripts/e2e.mjs` PASSED 54 checks; isolated seeded render-check on free port 44137
  PASSED (product) (4 renders + 2 reduced-motion runs; contrast lows 5.08/5.24/5.41/5.81; S1-S7
  0; first-fold Q1-Q5 in view at 1440 and 390; inert controls 13/13 at 1440 and 9/9 at 390; A1
  16/16 at 1440; first launch failed from a shell backgrounding mistake, clean rerun passed);
  `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`);
  `npm --prefix web audit --audit-level=high` 0 vulnerabilities; `git diff --check` clean; live
  daemon `:4780` untouched and still v0.1.1.
- **Review:** independent read-only reviewer verdict SAFE TO MERGE, no must-fix. Evidence:
  `store-events.ts:161-197` structured result/status; `engine-events.ts:62-93` warning/recovery
  and fallback; `server.ts:53` and `engine-state.ts:19` health/state `logs`; `fleet.ts:69-170`
  timeout/SIGKILL/1 MB cap/hard close; new tests cover failure/recovery and stubborn/noisy helper;
  focused tests 37 pass, full suite 249 (247 + 2 skipped without binaries), default stubborn
  probe 15,120 ms with no child. Non-blocking notes: health/state `logs` flag is not consumed by
  the web UI (the live warning `notice` is); process supervision duplicates `kernel-spawn.ts`;
  failure state is global, so the first success elsewhere clears it literally per "next
  successful append"; recovery-notice append failure branch is checked by reading, not a test.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B35 — Cover first-run folder picker and stop/steer end to end (e2e never opens
  `FolderBrowser`, clicks `Open this workspace`, clicks Stop or sends steer through the real UI).

## 2026-12-20 — B35 Cover first-run folder picker and stop/steer end to end

- **Base/PR:** base main `85b05a0eef7504cb6a67d75fbcfad90053385256` (B34 closeout merge); branch
  `factory/b35-e2e-picker-stop-steer`; PR #90 merged as `527914a4b1ef7d765bbe2130dc5c560adf053af3`; commits `720a755` (tests), `de0aa1b` (records).
- **Why:** e2e created projects directly through `POST /api/projects` and had no reference to
  `FolderBrowser`, `onPickFolder`, `Open this workspace`, `steer` or `/stuck`, so a broken
  first-run picker or Stop/steer control could ship green.
- **Change:** test-only edit in `web/scripts/e2e.mjs` (1,175 -> 1,315 lines, +3 checks, 54 -> 57),
  no product behavior change. Added a first-run check that creates a temporary non-hidden
  workspace under the real home (cleaned in finally), reloads the empty start plate, clicks the
  real folder button in `FolderBrowser`, waits for the selected path, clicks `Open this
  workspace`, and asserts the stored project path/name, a new empty idle run, the workspace in
  the sidebar, an enabled composer, then removes the project/temp dir and returns to the start
  plate. Added a steer check that starts `/stuck` through the real composer, sends steer through
  the real `Steer` button, and asserts server `turn.steered` with the exact text plus UI steer
  text and `Steer` marker. Added a Stop check that clicks the real `Stop` button, waits for
  `turn.cancel.requested` and cancelled `turn.ended` (default 15 s cancel grace; global grace
  left unchanged so the phone checks still see `/stuck` running), asserts Stop/Steer gone, Send
  visible, composer enabled, session idle, and a follow-up `/history-tail` prompt runs to
  `end_turn`.
- **Checks (branch, real output, exit 0):** `npm test` 249 tests, 249 pass, 0 fail, 0 skipped
  with proved binaries (247 pass + 2 skipped without); `npm run typecheck` pass; `npm run build`
  pass; `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 57 checks; isolated seeded
  render-check on free port 44237 PASSED (product) (4 renders + 2 reduced-motion runs);
  `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`);
  `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; live daemon `:4780`
  untouched and still v0.1.1.
- **Mutation proofs (scratch copy only, rebuilt per break, all exit 1):** breaking
  `FolderBrowser.pick()` to call `onPick(data.path + "-missing")` failed the picker check with
  `e2e FAILED: picked workspace is stored with its real path` (first check after start plate);
  breaking `handleStop` to return before posting `/cancel` let the steer check pass and failed
  with `e2e FAILED: Stop requests a cancel`; breaking the running steer branch to skip posting
  `/steer` failed with `e2e FAILED: server records turn.steered with the composer text while the
  turn runs`. All breaks and scratch copy removed; worktree left with only the intended diff.
- **Review:** independent read-only reviewer approved for merge, no must-fix. Evidence: picker
  uses real home listing click, path wait and `Open this workspace` click with server/UI state
  assertions and cleanup; steer asserts server event and UI bubble marker; Stop waits for
  cancel-requested and cancelled `turn.ended`, then asserts unlocked composer and a real
  follow-up turn; no Buffer `deepEqual`, large-file truncation, shared workspace, product change
  or side effect on existing checks. Non-blocking notes: steer UI assertion uses a nearest
  `flex-col` ancestor XPath (fails closed); server emits `turn.steered` before fake-fx steer
  acknowledgement, matching the asked "server sees it and UI shows it" assertion.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B36 — Fresh-checkout build page and user docs must match shipped behaviour.

## 2026-12-20 — B36 Fresh-checkout build page and user docs match shipped behaviour

- **Base/PR:** base main `1bd5138` (B35 closeout merge); branch `factory/b36-setup-page-docs`; PR #92 merged as `d1a3f1962045cdbc9f01b6cc1d55226344fab428`; commits `a697b1d` (fix/docs/tests), `b3f4d8a` (records).
- **Why:** a fresh checkout with no `web/dist` got a 403 JSON error at `/` instead of the setup page; docs claimed every changed file could be diffed and undone (shell writes cannot), omitted required `curl`, overstated CI triggers, and said a loopback Origin was required when a missing Origin is accepted.
- **Change:** `server/src/static-serving.ts` (106 -> 117 lines) checks for a usable directory with `fs.realpathSync` + `fs.statSync` before `resolveWithin`, so a missing/unusable static root serves `sendMissingBuild` (200 HTML, "web screen is not built yet") at `/`, 404 for other paths, and keeps 403 only for path/symlink escapes under a real root. `server/test/server.test.ts` adds `a missing FLEET_IDE_WEB directory serves setup HTML at the root`; new `server/test/docs-claims.test.ts` (51 lines) pins corrected claims in README, INSTALL, CONTRIBUTING and CODING_STANDARDS. Docs now say shell commands that write files have no diff and cannot be restored, file edits through edit tools/file API can be restored, `curl` is required for install/launcher, CI runs on pushes to `main` and pull requests, Host is always required and a present non-loopback Origin is rejected, and CONTRIBUTING says the daemon serves the setup page instead of 404. README/AGENTS test count is 251.
- **Before -> after:** isolated static route with nonexistent `FLEET_IDE_WEB`/`staticDir`: `GET /` 403 `{"error":"Forbidden"}` -> 200 `text/html` containing "web screen is not built yet"; non-root asset path 404; existing root with a missing `index.html` still serves setup HTML; escape/symlink under a real root still 403.
- **Checks (branch, real output, exit 0):** `npm test` 251 tests, 251 pass, 0 fail, 0 skipped with proved binaries (249 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass; `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 57 checks; isolated seeded render-check on free port 32817 PASSED (product) (4 renders + 2 reduced-motion runs); `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and still v0.1.1.
- **Revert proofs (scratch copy only, original worktree unchanged):** removing the early usable-root block in `static-serving.ts` failed `server.test.ts` (14 pass / 1 fail) at the new test with `AssertionError: 403 !== 200`; restoring README CI wording to `on every push and pull request` failed `docs-claims.test.ts` (0 pass / 1 fail); restored copy passed focused tests 16/16. All scratch copies and logs removed.
- **Review:** initial independent read-only reviewer found one must-fix: test count docs still said 249 after the suite grew to 251; fixed in README.md:201 and AGENTS.md:28. Reviewer otherwise approved static-serving order, static/doc tests, and all five doc fixes. Fixed test count in README.md:201 and AGENTS.md:28; independent final re-review approved for merge, no remaining must-fix. Non-blocking note that Origin wording could name the port match later.
- **Queue note:** audit wave B25-B36 is complete (12 items). Next queued honesty items, not started: B04b, B06, B07, B22, B21 ProofDetail Option 2.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B04b — Settings copy: theme names and permission-mode wording (queued honesty item, not started).

## 2026-12-20 — B04b Settings copy: theme names and permission-mode wording

- **Base/PR:** base main `580163f`; branch `factory/b04b-settings-copy`; commit `02e28ae`; PR #94 merged as `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`.
- **Why (high leverage):** The app told users two wrong things: a theme name that docs do not use ("Paper / Night" vs Day Press / Night Press), and a permission mode claiming "Full access never asks" when shell approval still depends on fx permission requests and Stolos policy. Stolos only auto-approves client `fs/write_text_file` writes (in `auto` and `full-access`; `server/src/engine-request.ts:123-125`) and launches `fx` with `--permission-mode` (`server/src/engine-connection.ts:39`).
- **Change:** Copy-only pass in `SettingsDialog.tsx`, `README.md` and `docs/adr/0002-flat-night-press-visual-system.md`. Theme labels are System / Day Press / Night Press; description: "System is the default and follows your desktop scheme. Day Press is the light theme; Night Press is the dark one." Permission copy in Settings and README: "Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy." README lead/tagline/limits no longer overclaim approval before every change; README screenshots section shares the theme sentence. Internal `system`/`light`/`dark` ids and `fleet-ide-theme` storage are unchanged; no behavior/default change; PR #54 UI look unchanged. Implements O-12 (permission-mode wording, D-12) and O-13 (theme naming, D-13).
- **Exact copy before -> after:** theme labels `System / Paper / Night` -> `System / Day Press / Night Press`; theme hint `Paper is the light theme; Night is the dark one.` -> `Day Press is the light theme; Night Press is the dark one.`; permission hint `Ask stops before every file change and command. Auto only asks when the engine flags risk. Full access never asks.` -> `Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy.` README line 18 no longer says "You see and approve each action" or "Nothing runs until you choose an option"; README line 143 and ADR 0002 use the same agreed copy / canonical names.
- **Checks (branch, real output, exit 0):** `npm test` 251 tests, 251 pass, 0 fail, 0 skipped with proved binaries (35 files; 249 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass; `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 59 checks (+2 Settings theme/permission checks); seeded render-check on free port 34161 PASSED (product) (4 renders + 2 reduced-motion runs); `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and still v0.1.1.
- **Revert proofs (trap/try-finally restore, rebuilt after restore):** old theme copy failed e2e `e2e FAILED: Settings names Day Press and Night Press`; old permission copy passed theme then failed e2e `e2e FAILED: Settings uses the agreed permission-mode copy`; old Settings theme copy failed `docs-claims.test.ts` at `/label: "Day Press"/`; old Settings permission copy failed `docs-claims.test.ts` at `Settings uses the agreed permission-mode copy`; old ADR 0002 line failed `docs-claims.test.ts` at `Settings dialog switches System / Day Press / Night Press.`. All mutations removed and final focused docs-claims plus full unit suite passed.
- **Review:** independent read-only reviewer found one must-fix: `docs/adr/0002-flat-night-press-visual-system.md:29` still said `System / Paper / Night`; fixed to `System / Day Press / Night Press` and pinned by the ADR assertion in `docs-claims.test.ts`. Reviewer verified Settings/README wording matches `engine-request.ts`, `engine-connection.ts`, permission validation/policy flow, internal ids/storage unchanged, no behavior/style change, e2e waits are not flaky, and no remaining must-fix.
- **CI:** PR #94 checks green (verify `test, typecheck, build, roles` 36s; `browser end-to-end (fake fx)` 4m37s; CodeRabbit skipped).
- **Queue note:** audit wave B25-B36 is complete (12 items); B04b completed (O-12 and O-13 implemented); next queued honesty items, not started: B06, B07, B22, B21 ProofDetail Option 2.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B06 — Vault memory path handling.

## 2026-12-20 — B06 Vault memory path handling

- **Base/PR:** base main `62014a2` (B04b closeout); branch `factory/b06-vault-path`; commit `b52b178`; PR #96 merged as `43a7374887028cae27feb222765c462dab1ca9ec`. CI on PR #96 green: `test, typecheck, build, roles` pass 44s; `browser end-to-end (fake fx)` pass 4m39s; CodeRabbit skipped.
- **Why:** Fleet Method memory read fixed `~/Work/vault` files and injected `(decisions.md not available)` / `(lessons.md not available)` when absent; the path was undocumented and not configurable. The kernel also told the agent to read a project note that Stolos never reads.
- **Change:** D-07 applied. Persisted setting `vaultPath` in `state.settings.vaultPath` (state schema/persistence in `Store`, exposed on `/api/state`, saved by validated `POST /api/settings`) plus env `FLEET_IDE_VAULT`; precedence saved setting > env > default `~/Work/vault`. Settings → Method → Vault path control shows the real default (`~/Work/vault` masked) and an inline error alert. Absent vault files omit their section and all placeholder text is gone. Project-note mismatch fixed by stopping the kernel from telling the agent to read a project note (removed from kernel rule 1, rule 12 and the Orient hint): no project-note reader or convention exists, and adding one would be a new memory system; the copy change is smaller and honest. Configured relative, missing non-default, secret, unreadable or unsafe paths fail visibly with status 400 at point of use using existing `expandHome`, `isSecretWorkspaceRoot`, `isSecretWorkspacePath` and `openReadFileNoFollow`; the missing default vault stays optional; the prompt is built before any fx child or log is created. README requirements/limits and INSTALL document the requirement, setting/env names, default, precedence and failure behaviour. Lesson recording (Retro) still uses the fleet helper; this item covers the memory read path only. No new memory system; PR #54 look and Day Press / Night Press names unchanged.
- **Checks (branch, real output, exit 0):** `npm test` 258 tests, 258 pass, 0 fail, 0 skipped with proved binaries (35 files; 256 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass; `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 60 checks (+1 Settings vault path control/default check); isolated seeded render-check on free port 45913 PASSED (product) (4 renders + 2 reduced-motion runs); `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and still v0.1.1.
- **Revert proofs (trap/backup restore, original worktree restored and focused tests re-run):** placeholder leak in `buildSystemPrompt` failed `method.test.ts`; restoring `Project note` in the Orient hint failed `method.test.ts`; emitting `-` for absent decisions failed `method.test.ts`; disabling the absolute-path check failed `method.test.ts`; disabling both secret-root checks failed `method.test.ts`; skipping API vault validation failed `server.test.ts` (`400 !== 200` path refusal); removing saved-setting wiring from `engine-context.ts` failed `engine.test.ts`; renaming the Settings input label failed `docs-claims.test.ts`; replacing the Settings helper default with `~/Wrong.` failed `docs-claims.test.ts`; removing `FLEET_IDE_VAULT` from README failed `docs-claims.test.ts`. All mutations restored; final `git diff --check` clean and status showed only the 22 intended files.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Initial reviewer must-fix: README still said 251 tests and stale CI counts (`239 pass, 2 skipped of 241`), and the UI default revert proof only covered the control label. Fixed README (`258 tests`; CI `256 pass, 2 skipped of 258`) and strengthened `docs-claims.test.ts` to pin the `defaultVaultPath`/`effectiveVaultPath` derivations and exact `Default: {defaultVaultPath}.` helper copy; follow-up reviewer confirmed all must-fix resolved and branch safe-to-merge. Non-blocking notes: `method.ts` re-stats the vault dir and `Store.getVaultPath()` is test-only; lesson recording path boundary noted above.
- **Queue note:** audit wave B25-B36 is complete (12 items); B04b and B06 completed; next queued honesty items, not started: B07, B22, B21 ProofDetail Option 2.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B07 — Real `fx` login guidance and real-engine smoke.

## 2026-12-20 — B07 Real `fx` login guidance and real-engine smoke

- **Base/PR:** base main `b51dc54` (B06 closeout merge); branch `factory/b07-fx-login-guidance`; commit `9a87922`; PR #98 merged as `e11267bbc1d4b563bf6b19de5f1a28658def1526`. CI on PR #98 green: run `50679408837` (overall ~4m28s; verify job 42s; browser job 4m22s).
- **Why:** Start page warning fired only when `state.fx.ready === false` (binary missing or not executable), not for a logged-out fx; copy told users to run `fx login codex` inside the warning and could imply Stolos checks login. No test used real fx.
- **Change:** D-08 applied. No login probe, token read, or network call added; `fx.ready` semantics unchanged. Start page (neutral line, always shown, not an alert), README and INSTALL now state: "Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error." Start warning stays gated by `state.fx.ready === false`; warning copy now says "The fx agent engine was not found or is not executable on this machine, so runs cannot start yet. Install fx, then restart Fleet IDE." Sidebar copy now says "fx not found or not executable: install fx and restart Fleet IDE". Before warning: "The fx agent engine was not found on this machine, so runs cannot start yet. Install fx, run fx login codex, then restart Fleet IDE." Added optional local `npm run smoke:fx` (`scripts/smoke-real-fx.mjs`, 199 lines): isolated daemon on free loopback port, temp workspace/data and empty temp vault under `~/Work/scratch`, nonexistent temp web root, `FLEET_IDE_FX` strict override (standard lookup otherwise), `FLEET_IDE_SMOKE_SCRATCH` test override, requires `end_turn` + `idle`, prints version/path/date, PASSED/FAILED, cleans up, never in CI, skips exit 0 before scratch/spawn when fx missing/non-executable. Documented in README, INSTALL, AGENTS and script header.
- **Real fx smoke (run 2026-12-20, exit 0):** real fx is installed at `/home/cayleb/.local/bin/fx`, version `0.0.21`. Real output (agent reply clipped by script at 500 chars):
  ```text
  Real fx smoke: 2026-12-20 fx 0.0.21 at /home/cayleb/.local/bin/fx
  Turn ended: stopReason end_turn, session status idle
  Agent reply: skill discovery warning: candidate "/home/cayleb/.agents/skills/omarchy" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reload skills; candidate "/home/cayleb/.agents/skills/omarchy-contribute" was skipped because its linked skill directory could not be resolved to an authorized readable directory; repair or remove the link, or authorize its external location, then reloa
  PASSED: real fx smoke completed one isolated turn
  ```
- **Checks (branch, real output, exit 0):** `npm test` 262 tests, 262 pass, 0 fail, 0 skipped with proved binaries (37 files; 260 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass (528 ms); `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 61 checks (+1 rendered start-page responsibility/healthy-no-warning check); isolated seeded render-check on free port 56887 PASSED (product) (4 renders + 2 reduced-motion runs; contrast 5.08/5.24/5.41/5.81; inert controls 13/13 at 1440 and 9/9 at 390; A1 16/16); `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and v0.1.1. Full gate ran before the final test-only docs-claims strengthening; after it, focused docs-claims passed.
- **Revert proofs (backup/trap restore, original worktree restored, focused suite 10/10 after):** changing StartPlate neutral responsibility copy failed `fx-guidance.test.ts` and `docs-claims.test.ts`; changing the StartPlate warning gate to always show failed `fx-guidance.test.ts`; making `isFxReady` ignore the executable check failed `engine-guards.test.ts` (`actual: true, expected: false`); reverting README responsibility wording failed `docs-claims.test.ts` (after strengthening README count to both Requirements and Limits, a single-occurrence revert failed at `README states the fx responsibility in both Requirements and Limits`); changing smoke missing-fx skip to exit non-zero failed `fx-smoke.test.ts` (`actual: 1, expected: 0`); reverting smoke temp vault to empty string failed the isolation assertion in `fx-smoke.test.ts`. All mutations restored byte-for-byte; no test daemons or fake-fx processes left.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Initial reviewer must-fix: smoke set `FLEET_IDE_VAULT=""`, which falls through to the default `~/Work/vault` and reads vault notes; smoke header claimed it never calls the network; smoke accepted any stop reason other than error/connection_lost. Fixed with an empty temp vault under scratch, narrowed header claim, strict `end_turn`+`idle` requirement, reuse of `isFxReady`/`resolveFxPath`, and an isolation test; follow-up reviewer confirmed all must-fix resolved and safe to merge after the full gate. Test runner found the docs-claims `includes` check passed when only one of two README copies was reverted; strengthened it to require both Requirements and Limits occurrences and proved the single-occurrence revert fails. Non-blocking notes: warning copy lives separately in StartPlate and Sidebar; smoke repeats small loopback API boilerplate.
- **Queue note:** audit wave B25-B36 is complete (12 items); B04b, B06 and B07 completed; next queued honesty items, not started: B22, B21 ProofDetail Option 2.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B22 — Honest coordinator and unknown update handling.

## 2026-12-20 — B22 ACP and feature honesty (D-05, D-06)
- **Change:** D-05 applied. No coordinator built; all runs stay solo. Removed the right-rail delegate label heuristic/count and its `Skills and delegates` section label; section is now `Skills` with paragraph "Solo run. Stolos runs one agent per run and does not create subagents." (before, when no heuristic tool matched: "Solo run. Subagents appear here when a run delegates."; when matched: "Delegates: <titles/names>"). `GLOSSARY.md` adds `Solo run` and `ACP support`, removes planned `Fleet coordinator` and `Delegate` entries; README limits add `Solo runs.` line. D-06 applied. Inbound ACP stays at the 3 implemented methods (`session/request_permission`, `fs/read_text_file`, `fs/write_text_file`); `engine-request.ts` unchanged. Unknown `session/update` variants in `engine-notifications.ts` default branch now emit one visible `warn` notice per variant per runtime episode through the existing notice/event-log path: `Unknown ACP session/update variant "<name>" was ignored.` (variant bounded with `oneLine(..., 120)`, missing becomes `(missing)`); dedupe set `Runtime.unknownUpdateVariants` initialized in `newRuntime`, so a new runtime/session shows one again; known variants unchanged. README and GLOSSARY state: "Stolos implements three inbound ACP methods: `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound requests get a method-not-implemented error. Unknown `session/update` variants show one visible notice per variant in a run episode, naming the variant, instead of being dropped silently." No other behavior change; PR #54 UI/Day Press/Night Press kept; live daemon untouched.
- **Checks (branch, real output, exit 0):** `npm test` 265 tests, 265 pass, 0 fail, 0 skipped with proved binaries (38 files; 263 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass (308 ms); `npm run roles` `role-coverage: ok`; `npm run e2e` PASSED 62 checks (+1 rendered right-rail solo-copy/no-delegate check); isolated seeded render-check on free port 35633 PASSED (product) (4 renders + 2 reduced-motion runs; contrast 5.08/5.24/5.41/5.81; inert controls 13/13 at 1440 and 9/9 at 390; A1 16/16); `npm run design:check` 2 baseline findings (Geist `web/src/index.css:9`, Geist Mono `:12`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and v0.1.1.
- **Revert proofs (backup/trap restore, original worktree restored, focused suite 4/4 after):** replacing the unknown-variant notice emit with a silent return failed `acp-honesty.test.ts` (`actual: 0, expected: 2`); removing the dedupe check failed `acp-honesty.test.ts` (`actual: 4, expected: 2`); sharing one unknown-variant Set across runtimes failed the new-episode test (`actual: 0, expected: 2`); restoring old right-rail copy failed `acp-honesty.test.ts` and `docs-claims.test.ts` (`RightRail shows the solo-run line`); reverting the README ACP support sentence failed `docs-claims.test.ts` (`README states the three supported inbound ACP methods and unknown-update notice`). All mutations restored byte-for-byte; no test daemons or fake-fx processes left.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Reviewer verdict safe to merge, no must-fix code findings; non-blocking note that docs said "per variant in a run" while dedupe is per runtime was fixed to "per variant in a run episode" in README/GLOSSARY and pinned in docs-claims. Test runner confirmed full gate green; e2e rendered right-rail copy/no delegate check exercised in browser.
- **Queue note:** audit wave B25-B36 is complete (12 items); B04b, B06, B07 and B22 completed; next queued item, not started: B21 ProofDetail Option 2.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** B21 ProofDetail Option 2.

## 2026-12-20 — B21 ProofDetail Option 2
- **Change:** Kept `web/src/ide/ProofDetail.tsx` in the screen layer. Inverted the last reverse edge (`components/fleet/TurnProof.tsx` lazy `@/ide/ProofDetail`): `TurnProof` exports `ProofRenderer`/`ProofRendererProps` and requires `renderProof`; `FleetThreadProps` requires `renderProof` and passes it through `FleetCtx` (now null-default with a clear missing-context error, no blank fallback) into `PartProof`/`TurnProof`; `Transcript.tsx` keeps the lazy `./ProofDetail` import and passes the lazy component as `renderProof`. No visual, open/close or accessibility change; `ChatHeader` unchanged. Fleet -> ide import edges went 1 -> 0; 3 ide -> fleet edges remain (`PermissionCard`/`RunChanges` -> `DiffView`, `Transcript` -> `FleetThread`). New `server/test/web-layering.test.ts` guards zero fleet -> ide imports (static/dynamic/type/relative) and compiles a temp fixture with `tsc` to prove missing `renderProof` fails with `Property 'renderProof' is missing ... FleetThreadProps` while a supplied renderer compiles. `web/scripts/e2e.mjs` proof sheet check now asserts Checks and Edits headings, Raw receipt and Escape close without changing the 62 count. Updated `.factory/ARCHITECTURE.md`, `.factory/BACKLOG.md`, README/AGENTS test counts to 267. `npm run roles` still credits Cult UI `Expandable` at `src/ide/ProofDetail.tsx`. No other product change; PR #54 UI/Day Press/Night Press kept; live daemon untouched.
- **Checks (branch, real output, exit 0):** before/after fleet -> ide edges 1 (`TurnProof.tsx:5 -> @/ide/ProofDetail` on main `ded244e`) -> 0; remaining ide -> fleet imports 3; `npm test` 267 tests, 267 pass, 0 fail, 0 skipped with proved binaries (39 files; 265 pass + 2 skipped without); `npm run typecheck` pass; `npm run build` pass (313 ms); `npm run roles` `role-coverage: ok` (`Cult UI Expandable (src/ide/ProofDetail.tsx)`); `npm run e2e` PASSED 62 checks (+ strengthened proof sheet check); isolated seeded render-check on free port 41495 PASSED (product) (4 renders + 2 reduced-motion runs; contrast 5.08/5.24/5.41/5.81; inert controls 17/17 at 1440 and 13/13 at 390; A1 20/20 at 1440); `npm run design:check` 2 baseline findings; `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean; markdown local-link check 39 tracked markdown files/40 local links/0 broken; live daemon `:4780` untouched and v0.1.1.
- **Render comparison (same seeded proof, main `ded244e` vs branch):** copied the same seeded fake-fx session data and workspace to both builds and captured the opened proof dialog in Chromium at 1440x900 and 390x844, light/dark; all 4 PNGs byte-identical (1440-light `2238b5ebbf0a` 25,537 B; 1440-dark `1c12c88de6c7` 25,959 B; 390-light `8283d571d5f3` 32,062 B; 390-dark `e62f67dda7d1` 31,825 B).
- **Revert proofs (backup/trap restore, original worktree restored, focused suite 2/2 after):** reintroducing lazy `@/ide/ProofDetail` in `TurnProof.tsx` failed `web-layering.test.ts` (`expected 0 fleet -> ide import edges, found 1: web/src/components/fleet/TurnProof.tsx:39 -> @/ide/ProofDetail`); making `FleetThreadProps.renderProof` optional failed the type check/fixture (`TS2322 ... renderProof: ProofRenderer | undefined ... not assignable to ProofRenderer`); replacing `renderProof={ProofDetail}` with `renderProof={() => null}` in `Transcript.tsx` failed full e2e (`waiting for getByRole('dialog').getByText('Proof')` timed out); restored, focused suite 2/2, typecheck and build passed. All mutations restored byte-for-byte; no test daemons or fake-fx processes left.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Reviewer verdict safe to merge, no must-fix code findings; removed an extra ide -> fleet type import from `Transcript` so the remaining ide -> fleet module edge count stays 3. Test runner confirmed full gate, render comparison and revert proofs green.
- **Queue note:** audit wave B25-B36 is complete (12 items); B04b, B06, B07, B22 and B21 (including ProofDetail Option 2) are done; all queued backlog items are done. Next factory step, not started: v0.4.0 release and hygiene closeout.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults".
- **Next item:** v0.4.0 release and hygiene closeout.

## 2026-12-20 — v0.4.0 release and GitHub hygiene closeout

- **Base/PR:** base main `4add886dede3973de6d012bb6a432dee669d96fc`; release branch `factory/v0.4.0-release` in worktree `/home/cayleb/Work/scratch/stolos-release`; commit `16295cf90d9f7d3bb93a9e47418d5ad54a2a9ff5`; PR #104 merged as `424467a1516fd15320dd6f2fb2474a0e357d30ac`. Closeout records on branch `factory/v0.4.0-closeout` from origin/main `424467a` (records-only PR).
- **Owner ask:** 20 Dec 16:26 "dont forget to also update the releases on the github + keep the hygiene on point". Owner decision rule applied to every choice: pick the option that makes it easiest and best for the user to complete any task. Chosen options: one release PR for version/CHANGELOG/template updates, then tag the release merge commit after main CI green, publish release notes matching the CHANGELOG with a short Upgrade line and evidence line, then a separate records-only closeout PR; README/INSTALL have no explicit version line (dynamic release badge), so no version edit there; bug form placeholder and PR template counts were refreshed to 0.4.0/267/62 because stale counts and placeholder make issue/PR reporting harder; issue forms/config validated before merge; no workflow change needed for tag CI because the tag points to the same commit SHA as green main CI.
- **Release prep:** version `0.4.0` in `package.json`, `web/package.json`, `web/package-lock.json` root and `packages[""]`, `server/src/version.ts`; CHANGELOG `0.4.0` (2026-12-20) filled from merged PRs since v0.3.0 (tag `76e5e16`) grouped Added/Changed/Fixed/Docs with measured facts and PR numbers, `[Unreleased]` empty, compare/tag links updated; `.github/ISSUE_TEMPLATE/bug_report.yml` placeholder `v0.4.0`; `.github/pull_request_template.md` counts 267 tests (265 pass + 2 skipped CI), e2e 62. Independent reviewer found missing PR #54 unslop UI bullet and wrong PR citations; fixed (PR #54 bullet added with measured ADR 0011 facts; Fixed/Docs citations corrected; release-check line clarified) and follow-up review resolved all must-fixes.
- **Release commit checks (committed head `16295cf`, independent test runner + local rerun):** `npm test` with temporary `core/build` symlink -> `267 tests, 267 pass, 0 fail, 0 skipped, 39 files` (symlink removed; 265 pass + 2 skipped without binaries in CI); `npm run typecheck` pass; `npm run build` pass (Vite built in 428 ms); `npm run roles` `role-coverage: ok` (Cult UI `Expandable (src/ide/ProofDetail.tsx)`); `npm run e2e` PASSED 62 checks; isolated seeded render-check on free port 44151 PASSED (product) (4 renders + 2 reduced-motion runs; contrast lows 5.08/5.24/5.41/5.81; inert controls 13/13 at 1440 and 9/9 at 390; A1 16/16 at 1440); `npm run design:check` 2 baseline findings (Geist, Geist Mono); `npm --prefix web audit` 0 vulnerabilities; markdown links 39 tracked files/40 local links/0 broken; `git diff --check` clean; `node --test server/test/docs-claims.test.ts` 1/1 pass after final CHANGELOG wording-only edit. `npm run build` wrote only ignored `web/dist` in scratch worktree; Desktop `web/dist` and live `:4780` daemon untouched (healthy v0.1.1).
- **Release/CI:** PR #104 checks green (`test, typecheck, build, roles` 43s; `browser end-to-end (fake fx)` 4m25s; CodeRabbit skipped); merged as `424467a`. Main CI run `50691011899` on `424467a` completed success (both jobs success; browser job 4m18s). Annotated tag `v0.4.0` created on `424467a`, pushed (`refs/tags/v0.4.0` tag object `7b7df46b3d397b4c46994f92ca159e5680325cce`, peeled `424467a1516fd15320dd6f2fb2474a0e357d30ac`); tag-commit check-runs both success on `424467a` (CI workflow triggers on main push/PR, not tag push, and the tag is on the green main release merge commit). GitHub release `v0.4.0` published 2026-12-20T22:56:17Z at https://github.com/cayleb-james2008/stolos/releases/tag/v0.4.0, title `v0.4.0`, not pre-release, body is CHANGELOG 0.4.0 section plus `Upgrade: run npm --prefix web ci && npm run build, then restart the daemon to serve v0.4.0.` and evidence line `267 tests, e2e 62, render-check pass`.
- **Hygiene after changes (real reads, read-only):** branches only `main` after closeout cleanup (release branch deleted on merge; closeout branch removed after merge); open PRs none; open issues none; CI green on main `424467a` and tag commit `424467a`; `delete_branch_on_merge: true`; repo public; issues on; wiki off; discussions off; homepage empty; description `Stolos (Fleet IDE): a local-first coding workspace with approval before edits and proof after every turn.` and topics unchanged; issue forms `bug_report.yml`, `feature_request.yml`, `config.yml`, `ci.yml`, `dependabot.yml` parse as YAML, issue form structure valid, referenced labels `bug`/`enhancement` exist; 13 labels with 0 duplicates; `docs/images/social-preview.png` exists and tracked (63,108 bytes), `usesCustomOpenGraphImage: false`. Manual owner step: upload `docs/images/social-preview.png` in GitHub repo Settings > General > Social preview.
- **Records updated:** `.factory/EXECUTION_STATE.json`, `CONTROL.md`, `PROJECT_STATE.md`, `METRICS.md`, `QUALITY_STANDARDS.md`, `BACKLOG.md`, this log; vault `/home/cayleb/Work/vault/projects/stolos.md` updated only with release facts (v0.4.0, tag/commit/URL, checks, hygiene; live daemon still v0.1.1).
- **Queue note:** all queued backlog items are done; v0.4.0 release and hygiene closeout completed; no next item queued.
- **Next item:** none queued; awaiting owner direction (optional manual social-preview upload and optional owner-approved daemon restart remain owner steps).

## 2026-12-20 — B37 evidence-linked Retro lessons
- **Base/PR:** base main `e7d048f99cb376c102f8e6c1c004890cb45d9275`; feature branch `factory/b37-evidence-lessons` in worktree `/home/cayleb/Work/scratch/stolos-b37`; commits `818114e` (feature + B37-B40 records + D-15) and `8fd794e` (missing-default-vault inbox fix); PR #106 merged as `fc91016eefe8aaac03c562e961ef199627e8bcee`. Closeout records on branch `factory/b37-closeout` from origin/main `fc91016` (records-only PR). Owner decision rule D-15 applied to every choice.
- **Owner ask/rule:** B37 evidence-linked Retro lessons; add B37-B40 and D-15 records; owner rule D-15: every decision picks the option that makes it easiest and best for the user to complete any task. Chosen options: keep existing hand-edited `lessons.md` untouched and add a sidecar `lessons.json` plus generated `lessons.index.md` (one line per accepted lesson, no header, hard cap 50 lines, 160 chars/line, stated ~2,000-token budget) because it is smaller and clearer than rewriting prose into Markdown and makes data loss impossible; generate the index at write time and load only it at session start, with full bodies on demand; capture automatically on session end through an optional `Engine.onSessionEnd` callback wired only in `main.ts` so bare engine tests stay side-effect free; deterministic extraction from real events with evidence-or-drop; promotion proposed only (new promotion on an accepted lesson returns to Proposed for review, removes its index line until accepted, and refreshes `why`); review inbox in the existing Retro dialog with Proposed default/newest first, one-click Accept, Reject with required short reason; a missing default vault shows an empty inbox while configured missing/corrupt paths fail clearly with no partial write.
- **Change:** new `server/src/lessons-model.ts` 92, `lessons-io.ts` 177, `lessons-trace.ts` 115, `lessons-retro.ts` 256, `lessons.ts` 168, `routes/lessons.ts` 36; `method.ts` 211 -> 241 (injects accepted index; still injects legacy ranked prose); `server.ts` 279 -> 282; `server/src/main.ts` passes capture callback; `engine.ts` adds optional onSessionEnd; `engine-operations.ts` manual retro creates evidence-linked proposal or drops with no traceable turn; `web/src/ide/dialogs/RetroDialog.tsx` 75 -> 177 and new `LessonRow.tsx` 147 (evidence links/Open run, full body on demand, Accept, Reject reason, Proposed/Accepted/Rejected tabs); App/Sidebar/palette/Settings wording updated; README/INSTALL/GLOSSARY/AGENTS/CHANGELOG and test counts 277/64 updated; `.factory/BACKLOG.md` adds B37-B40, `.factory/DECISIONS.md` adds D-15, `.factory/QUALITY_STANDARDS.md` count history updated. Existing `lessons.md` is never rewritten.
- **Checks (branch, real output, exit 0 unless noted):** `npm test` 277/277 with proved binaries (40 files; 275 pass + 2 skipped in CI); `npm run typecheck` pass; `npm run build` pass; `npm run roles` `role-coverage: ok` (credits `LessonRow.tsx` Badge); `npm run e2e` PASSED 64 checks (UI-opened Lesson inbox, two seeded proposals with evidence links, Accept writes `lessons.index.md`, existing Settings default `~/Work/vault` assertion kept with temp vault isolation); seeded render-check PASSED on free port 38619 and on free port 48327 with absent default vault; `npm run design:check` 2 baseline findings (Geist, Geist Mono); `npm --prefix web audit` 0 vulnerabilities; markdown links 39 tracked files/40 local links/0 broken; `git diff --check` clean; `docs-claims.test.ts` pass. CI: PR #106 run `50699322176` green (tests/typecheck/build/roles 43s; browser e2e + render-check 4m31s); initial CI run `50698470043` failed render-check because opening the Lesson inbox against a missing default vault returned HTTP 400; fixed in `8fd794e` and reproduced locally with `HOME` pointing to a temp home lacking `Work/vault` (status 200, render-check PASSED).
- **Revert proofs (hash-verified restore, focused tests green after):** evidence-or-drop filter disabled failed `evidence-or-drop...` and `traceableFile` accepting fabricated file:line failed the same test; promotion threshold `>=2` -> `>=3` and auto-accept mutation failed both promotion tests; disabling both 50-line guards failed `index cap is enforced at 50 lines...`; accept/reject status mutations failed `accept and reject change status and update the index...`; corrupt store returning empty failed `missing or corrupt vault path gives a clear error and no partial write`; disabling legacy `lessons.md` read failed `existing prose lessons.md still loads...`. All files restored to matching SHA-256; final full suite 277/277.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Initial reviewer found must-fixes: gate-less turn evidence was wrongly dropped while fabricated `file:line` could pass; real permission rejection shape never triggered; accepted lesson promotion was invisible in default Proposed inbox; Settings default input e2e assertion had been replaced; index constants lived in `method.ts`; `RetroDialog.tsx` was 322 lines; duplicate key logic. Fixed with exact `rawInput.path`+`line` validation, turn-only evidence acceptance, real `reject_once` detection, promotion returning accepted lessons to Proposed, preserved Settings assertion via temp setting toggle, constants in `lessons-model.ts`, split `RetroDialog`/`LessonRow` and `lessons-io`/`lessons`, shared `evidenceKey`, added regression tests; follow-up reviewer confirmed all fixed and approved after records count/test title nits (updated). Test runner reran full gate and all revert proofs green. Non-blocking notes: deterministic extraction only catches recorded failure patterns; promotion cap errors surface at accept until a lesson is rejected; vault-path helper ownership is split between method and lesson IO (no cycle).
- **Safety:** Desktop checkout stayed clean at `e7d048f99cb376c102f8e6c1c004890cb45d9275`; live daemon `:4780` untouched and healthy at v0.1.1; real vault `~/Work/vault` has no new `lessons.json` or `lessons.index.md`; Desktop `web/dist` untouched; scratch temp cleaned; PR #54 UI and Day Press/Night Press kept; no B38-B40 product code implemented.
- **Queue note:** B37 done; B38 proof contract before edit, B39 replay-linked proof ledger and B40 risk-tiered autonomy are queued and not started. No next item selected.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults"; D-15 owner rule resolved 2026-12-20.
- **Next item:** none selected; awaiting owner direction (B38-B40 queued; optional manual social-preview upload and optional daemon restart remain owner steps).

## 2026-12-20/21 — B38 proof contract before edit
- **Base/PR:** base `5e66246` (after B37 closeout); branch `factory/b38-proof-contract`; PR #108; feature commit `d77859c`; merge `8d7b154fb460fd1d6ad2b1990fa13707416d46c0`.
- **Owner rule / option chosen:** D-15. Chose a compact structured `<done_contract>` block emitted by the method prompt only for non-trivial edit tasks, with Fleet filling the exact user request from the turn message and the engine deterministically capturing the real pre-first-edit baseline and post-last-edit evidence, plus a three-state contract verdict inside the existing `fleet-gate-receipt v1` so turns without a contract and all old receipts/records behave exactly as before. Why: the user sees the real ask, baseline, evidence and verdict first without a new form, pure questions and tiny edits add no friction, generic passing checks cannot hide a failed real criterion, and every existing turn stays compatible.
- **Change:** optional `done_contract` on turn/proof/transcript records with exact user request, 1-3 criteria and one exact check command or workspace-relative artifact each; parser/validator `done-contract.ts`; edit-start baseline capture on tool, shell and bare inbound fs write paths (single `markEditStarted` guard) and contract rejection after edit start; finalize post-edit evidence and attach to proof; receipt format/parser split into `gate-receipt.ts`; proved Rattle core `main.rt` and TS mirror return `VERIFIED`/`NOT VERIFIED`/`INCONCLUSIVE` for contract receipts (missing baseline, error/unmapped evidence, missing exit code and malformed criterion lines are `INCONCLUSIVE`; zero-edit/no-op contracts are `NOT VERIFIED`), legacy verdicts unchanged; proof sheet `DoneContractBlock` shows contract/baseline/evidence/verdict first and raw checks on demand for contract turns while legacy structure and B21 `renderProof` path stay; compact contract line in run header; new verdict stamps/labels and plain search text; method prompt instruction; seeded eval fixture with deliberate no-op regression; fake fx contract cases; parity table with 13 contract cases + legacy cases and clear mismatch messages; overhead script/test and docs updates. Modules under 300 lines except the Rattle single-file core (311 lines).
- **Checks (branch, real output, exit 0 unless noted):** `npm run core:prove` passed (gate binary `46c46d82…`, theorem `532dbf13…`); `npm test` 300/300 with proved binaries (43 files; 297 pass + 3 skipped in CI without Rattle binaries); `npm run typecheck` pass; `npm run build` pass; `npm run roles` pass; `npm run e2e` PASSED 68 checks (contract bad-patch `NOT VERIFIED`, contract cards/baseline/evidence/raw checks, pure-question no-contract proof, no-baseline `INCONCLUSIVE`); seeded render-check PASSED on free port 32833 (4 renders + 2 reduced-motion runs); `npm run design:check` 2 findings at recorded baseline 2; `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean. CI on PR #108 green (run `50708505529`: tests/typecheck/build/roles and browser e2e pass).
- **Overhead (6-task seeded set, 5 contract turns):** added engine work median ~0.01 ms/turn against a 16.5-23.1 ms typical seeded edit turn = ~0.05% (below the 20% guard; no warning needed); tokens ~118.3/turn estimate = method prompt 91.5 + contract block 26.8 at ~4 chars/token (exact prompt delta 366 chars, average block 107 chars; fake fx usage is fixed, so this is an estimate, not real model telemetry).
- **Revert proofs (all failed as expected, then restored green):** (A) bad patch: breaking TS contract fail handling made bad-patch expected `NOT VERIFIED` fail and parity fail; (B) missing baseline: accepting missing baseline made the test return `VERIFIED`; (C) pure question: synthesizing a contract failed the no-contract pure-question test; (D) parity: mutating TS mirror failed with `contract parity mismatch ... Rattle=NOT VERIFIED mirror=VERIFIED expected=NOT VERIFIED`; mutating Rattle `main.rt` and rebuilding failed with `Rattle=VERIFIED mirror=NOT VERIFIED expected=NOT VERIFIED`, restored source and proved binary hash; (E) no-op regression eval: breaking zero-edit contract guard failed the seeded deliberate-no-op eval task. Focused suites restored 28/28 green.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Initial reviewer found must-fixes: fs-API edits bypassed baseline capture, contract could arrive after a mutation started but before completion, malformed criterion receipt lines were dropped, and the contract row collided at 390x844. Fixed with shared edit-start baseline capture on tool/shell/fs paths, edit-started contract rejection, malformed/missing-exit `INCONCLUSIVE` in both TS and Rattle, conditional mobile header rows, and new focused tests; re-review safe-to-merge. Non-blocking notes: deterministic overhead time measures engine work rather than full model latency, token overhead is a stated estimate because fake fx usage is fixed, and three edit-start call sites share one helper but are not a single owner.
- **Safety:** Desktop checkout stayed clean at `5e66246`; live daemon `:4780` untouched and still v0.1.1; Desktop `web/dist` untouched; real vault only project note updated; scratch temp cleaned; PR #54 UI / Day Press / Night Press kept; B40 remains queued; approval defaults unchanged.
- **Queue note:** B38 done; B39 replay-linked proof ledger and B40 risk-tiered autonomy remain queued and not started. No next item selected.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults"; D-15 owner rule resolved 2026-12-20.
- **Next item:** none selected; awaiting owner direction (B39-B40 queued; optional manual social-preview upload and optional daemon restart remain owner steps).

## 2026-12-20/21 — B39 replay-linked proof ledger
- **Base/PR:** base `8d7b154fb460fd1d6ad2b1990fa13707416d46c0` (after B38 closeout); branch `factory/b39-proof-ledger`; PR #110; feature commit `bcb2765`; merge `48195d9e57bdb6419db6d34a4343cbb640d5b630`; PR CI run `50720907847` green.
- **Owner rule / option chosen:** D-15. Reused existing stable event identity `seq` and existing session replay transcript/event log: additive `evidenceEventIds` (IDs only) plus per-item seqs on every receipt, proof and B38 contract verdict, and one read-only deep-link focus path in the existing transcript. No separate ledger file, new endpoint or second log format. Why: smallest, always tied to the real log, stable across restart and compaction, no extra writes.
- **Change:** new `server/src/evidence.ts`, gate structural evidence validation (`evidence_ledger v1`) in both Rattle `core/rattle/src/main.rt` and TS mirror (`server/src/gate.ts`/`gate-receipt.ts`), receipt/proof/done-contract evidence IDs, auto-mode fs writes emit existing-format `tool.update` replay events, `web/src/ide/ReplayLink.tsx`, `useReplayFocus.ts`, `useAskVerify.ts`, `ProofDetail.tsx`, `DoneContractBlock.tsx`, `useSessionOpen.ts`, `App.tsx` (300), `web/src/components/fleet/ReplayEventCard.tsx`, `FleetThread.tsx`, `FleetParts.tsx`, `web/src/lib/reduce.ts` (300); tests `evidence.test.ts`, `evidence-gate.test.ts`, `gate-core.test.ts`, `web/scripts/e2e.mjs`; docs README/GLOSSARY/`docs/rattle-backend-plan.md` (single-file Rattle core exception).
- **Checks (branch, exit 0 unless noted):** `npm test` 307/307 (45 files, 0 skipped) with proved binaries; `npm run typecheck` pass; `npm run build` pass; `npm run roles` pass; `npm run e2e` PASSED 74 checks; seeded render-check PASSED on free port 42183; `npm run design:check` baseline 2; `npm run core:prove` passed (15/15 parity; gate binary `9dcaac8ca07577a7304983b7a41ee32f639d33616636e3afcb4ab669c8722044`, theorem `8b91edbefcd03e7edce8da2003d92d244273c1129034b72329f951293e8eedd7`; policy `cfdb2eed…`/`da08432e…`); `npm --prefix web audit` 0 vulnerabilities; `git diff --check` clean.
- **Revert proofs (all failed as expected then restored green):** missing evidence IDs/collector; ReplayLink hidden (full e2e); gate validation bypassed; legacy link area shown (full e2e); foreign-session accepted. Focused/full suites restored green.
- **Review:** implementer + independent read-only reviewer + independent test runner used. Reviewer re-review verdict safe-to-merge after two rounds; must-fixes fixed (structural ledger bypass, docs map, module line limits, auto-fs evidence, stale focus filter, legacy contract e2e fixture).
- **Safety:** Desktop checkout stayed clean and fast-forwarded to `48195d9`; live daemon `:4780` untouched and still v0.1.1; Desktop `web/dist` untouched; real vault only project note updated; scratch temp cleaned; PR #54 UI / Day Press / Night Press kept; B40 remains queued.
- **Queue note:** B39 done; B40 risk-tiered autonomy remains queued and not started. No next item selected.
- **Open decisions:** none open; D-05 to D-14 remain resolved from Cayleb's "use your defaults"; D-15 owner rule resolved 2026-12-20.
- **Next item:** none selected; awaiting owner direction (B40 queued; optional manual social-preview upload and optional daemon restart remain owner steps).
