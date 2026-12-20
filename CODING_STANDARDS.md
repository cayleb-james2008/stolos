# Coding standards

These are the local conventions the agent should follow. The gates enforce most of them; the
rest are judgement calls.

## TypeScript (server)

- Run under Node 26 type stripping: no enums, namespaces, parameter properties or decorators; use
  `import type` for type-only imports and keep relative import extensions (`.ts`).
- Keep pure logic in testable functions (`classifyTS`, `parseReceipt`, `previewForTool`,
  `resolveWithin`, `isCheckCommand`, `isSecretWorkspacePath`, etc.) and cover it in
  `server/test/*.test.ts`.
- Receipts are honest: only execute tools that run a known verification command count as checks
  (`isCheckTool`/`isCheckCommand` in `tools.ts`; read-only inspection, navigation, arbitrary
  scripts, inline interpreter bodies and mutating commands are excluded, while known test/build/
  lint/typecheck tools stay checks). Pipeline and `||` segments are scanned for writes (including
  redirects) but never count as checks. Shell commands that write files are recorded as `shell`
  edits, and a write whose bytes match the existing file is not counted as an edit. Validate and
  sanitize ACP tool `kind`/`name` to safe tokens and percent-escape every receipt field to one
  safe token so no field can add a receipt line. Prefer ACP tool status plus an exit code or
  failure text; do not count an inspection command as a passing check.
- Validate every path that comes from the client with `resolveWithin` or `expandHome`; reject
  traversal (including symlinked parent directories for files that do not exist yet) and any
  request whose `Host` is not loopback. An `Origin` header is allowed only when it matches
  loopback; a missing `Origin` is accepted.
- HTTP handlers: mutations require `content-type: application/json` and a loopback `Host`; reject
  an `Origin` header when present if it is not loopback/allowed. SSE events carry monotonically increasing `seq` per session; `Engine` seeds
  `seq` from the persisted logs so restarts never rewind it.
- The session event log is the durable record: on daemon start, close any open turn or pending
  permission left by the previous process (`connection_lost` / cancelled) so replay is honest.
  Replay reads the full log (never a silent tail cutoff), and appending after a torn last line
  terminates that line first. A structurally invalid `state.json` is quarantined, never
  overwritten; an unreadable existing `state.json` (any read error other than `ENOENT`) stops
  startup untouched, and a failed save stays dirty and retries with bounded backoff until a
  rename succeeds. Removing a session unlinks its event and fx logs.
- Treat ACP client file writes as untrusted: confine the path and re-check it when a pending
  card is approved, require an active turn, ask in ask mode (auto/full-access follow the mode),
  honor only permission options the engine actually offered, and record the edit once in the
  receipt. `fs/write_text_file` is never a permission bypass. Broadcast removal events without
  writing to a deleted log. Keep a resolving approval visible until it settles, capture its
  original connection and turn before awaiting policy, and respond or write only if that
  connection is still current and live for that active turn; otherwise emit exactly one cancelled
  `permission.resolved` and do not write. Close, cancel, connection exit, turn end and dispose use
  the same settle guard so a request settles once and a late resolve returns `{ ok: true }` when
  cleanup already settled it.
- Workspace file preview routes (`GET /api/projects/:id/files` and `/file`) use
  `resolveWithin(project.path, …)`, reject any requested or resolved relative path with a
  segment starting `.` (so direct hidden paths, hidden names that resolve to visible targets and
  symlinks to hidden targets are blocked), skip escaping symlinks, return a 512 KB text preview
  with binary detection, and never write. Keep them read-only and covered by the confinement
  tests.
- Idle engine eviction: after `FLEET_IDE_IDLE_MS` (default 15 minutes; 0 disables) with no turn,
  pending permission or in-flight engine call (`setConfig`, `compact`, `rename` hold a busy
  count), close the fx child without emitting a disconnect notice; timers are bound to the runtime
  and connection they were scheduled for. Detach (idle eviction, the close command) never sends
  `session/close` because fx drops the ability to resume a closed session; only explicit
  session/workspace removal sends it (`closeRuntime(id, { destroy: true })`). Switching viewed
  runs asks the server to close the old runtime only when idle (`onlyIfIdle: true`), so a
  background turn or pending approval is never cancelled. If `session/resume` fails with session-not-found, open a fresh fx
  session and emit a warning notice when the run already had turns. A cancelled turn arms
  `cancelGraceMs` (default 15 s, `FLEET_IDE_CANCEL_GRACE_MS`); if fx ignores `session/cancel`
  the turn finishes as cancelled and the child is detached with a notice. Any permission still
  pending when a turn ends is answered cancelled and resolved so it cannot wedge the runtime.
  `dispose()` and daemon shutdown must await `fx` child exit (SIGKILL after the 1500 ms grace;
  keep the kill timer referenced while waiting and clear it on exit) so no child survives a
  stop; normal stops must stay prompt. `probeFxVersion()` uses the same referenced SIGKILL
  escalation after its 2500 ms timeout. `dispose()` must write no events after shutdown (guarded
  in `emit`/`broadcast` and the await paths). Gate events carry `turnId` alongside the result so
  the transcript can keep one proof per turn. Serialize gate classification and emission per
  session in turn finish order (a per-Engine promise queue), even when an earlier kernel call is
  slow; keep receipts and verdicts unchanged and do not rely on the reducer to fix event order.
- Unfinished tool steps become honest failures on every turn-stop path (`finishTurn`,
  `finishBrokenTurn`, engine exit/close, cancel grace) and on restart recovery
  (`server/src/tool-recovery.ts`); keep receipts and gate verdicts unchanged and never double-fail
  the synthetic fs write card already failed by pending-permission resolution.
- The client `fs/read_text_file` handler stays inside the workspace and refuses secret files
  with `isSecretWorkspacePath` (dotenv names, key directories, key/credential extensions and
  credential filenames). Advertise only ACP client capabilities that are implemented (fs read and
  write; no terminal/auth). Previews, search and edit snapshots apply the same secret-file guard.
- Workspace file reads (`openReadFileNoFollow`) open with `O_NONBLOCK` and `O_NOFOLLOW`, check
  `fstat().isFile()` and reject non-regular files such as FIFOs with a normal 400-style error
  before reading, so preview, ACP read and write pre-read cannot hang the event loop. File writes
  replace the target through a same-directory temp file with mode preservation, a same-inode (or
  absence) check before rename, and an atomic rename; clean the temp on any failure and record no
  edit or snapshot when the write fails. A failed write leaves the original bytes intact,
  including files over 2 MB.
- Prompt images: validate through `normalizePromptImages` (PNG/JPEG/WebP/GIF, base64, ≤4 MB
  each, ≤4 per prompt; session POST routes accept up to 24 MB JSON); send ACP image blocks
  `{type:"image", data, mimeType}` alongside the text block; emit them on `user.message` so
  replay keeps them. Image-only prompts are allowed; steers stay text-only.
- Edit snapshots: save the previous raw bytes (base64 + size in `SnapshotRec`) via
  `Store.saveSnapshot` from bytes freshly read at execution or approval time for an
  approval-gated write, and refresh the same snapshot immediately before an actual
  `fs/write_text_file` write. Never save snapshots while previewing before approval; keep none
  for denied writes, failed fs writes or no-op edits. Never snapshot secret paths or files over
  2 MB, and use a unique snapshot key per write request so repeated auto-mode writes each keep
  their state. Restore via `Engine.restoreSnapshot`: operate on the lexical path under the real
  workspace root, reject paths outside or with any existing symlink component, secret paths and
  directories, write raw bytes (or unlink when `existed` was false), and emit a notice. Legacy
  `before` string snapshots normalize to base64. Session removal deletes its snapshots folder.
  Snapshot ids must match `/^[A-Za-z0-9_-]+$/`.
- Workspace search (`server/src/search.ts`) is bounded (80 matches / 1500 files / 20,000 entries
  / 512 KB per file / 5 per file), counts every non-hidden file and entry against those bounds,
  skips hidden entries, secret paths, binary files and common build folders, skips symlink
  targets whose resolved workspace-relative path is hidden, secret or in a skipped folder, never
  follows a symlink outside the workspace, and sets `truncated` only when a match, file or entry
  was actually left out.
- Event logs: `Store.appendEvent` caches the expected tail size+mtime and re-reads the last byte
  whenever the file changed (including a same-size external rewrite); `Store.compactSessionLog`
  (called at turn end over 256 KB and at least 200 merge events) merges consecutive streamed
  deltas and repeated tool updates atomically, preserving seq and final state. Replay via
  `Engine.eventsFor` returns the compacted sequence. `Engine.emit` drops session-scoped events
  for a removed session so late async callbacks cannot recreate its log. `appendEvent` returns
  a structured result; on a write failure `Store.logStatus()` (also `/api/health` and
  `/api/state` `logs`) reports `incomplete: true`, `droppedEvents` and the error while live
  events still broadcast and one non-persisted warning `notice` is emitted per failure episode.
  The next successful append clears the flag and persists a recovery `notice` with the missed
  count so reload still shows the run was incomplete.
- Lesson helper: `addLesson` runs `python3` with an explicit 15 s timeout, SIGTERM then SIGKILL
  after 100 ms, and a shared 1 MB stdout+stderr cap; timeout or overflow kills the child and
  returns a bounded `{ ok: false, output }` result.
- Don't hold credentials or write them to logs. Engine errors are reported to the UI as text, not
  stack traces with environment detail.

## React + Tailwind (web)

- Function components, React 19. Use the screen-layer helpers in `src/ide/` and house primitives
  in `src/components/`. No raw `<button>` in scanned screen files; use the COSS UI `Button`.
- Colours and spacing come from Tailwind token utilities; no literal hex outside `tokens.css`.
  Surfaces are flat: `bg-canvas`, `bg-board`, `bg-surface`, `bg-track`; hairlines from
  `border-hairline`. No `backdrop-blur`, glass fills, glows, background grid or gradient button
  fills; use monochrome ink primary buttons and one restrained teal accent (ADR 0011).
- Minimum text size 12px. Body text uses `text-ink` / `text-ink-2`; `text-ink-3` is for
  secondary labels and must still meet 4.5:1 on its background (both themes).
- Every control needs a visible `:focus-visible` outline (2px `--blue`, 2px offset) and hover and
  pressed states. Prefer native buttons and links; avoid Radix `asChild` on non-interactive
  elements.
- Sheets and dialogs use `FocusSheet` / the COSS dialog. No fixed bottom overlays in screen files
  (the product rules check for it).
- Review surfaces must not hide risk: approval and tool diffs show the path/counts and expand to
  the full preview (`DiffView` labels "Show all N lines" or "Show preview (N lines)" and keeps
  the server-trim notice visible when truncated); approval cards show the working folder
  (`Runs in`, masked home) when the tool reports one; long tool parameters and results expand on
  demand. Each turn's gate event renders its own proof card in the transcript (opens the receipt
  sheet); the header and right rail track the latest verdict. Once a run has edits the header's
  Changes trigger opens the Changes sheet (`RunChanges`), grouping completed tool diffs and
  receipt edit paths (shell writes included) by file; no-op edit previews are omitted.
- Plan updates render each entry's status (completed / in progress / pending), not as a flat list.
- The workspace files sheet is read-only; the engine slash commands in the composer merge built-in
  `/compact` and `/rename` (which call their session routes) with `transcript.commands`.
- Overlays are flat and tokenised: use `bg-scrim` (`--scrim`), no `backdrop-blur` or literal
  white/black overlay fills. Reopening/reconnecting the active run keeps
  its draft and attached images; a gate for a non-active run shows a finish toast with **Open
  run**; the compact sessions FocusSheet (<768px) dismisses on navigation.
- Motion: durations and curves live in `src/motion.ts`; use the shared presets. All animation
  collapses under `prefers-reduced-motion` (`MotionConfig reducedMotion="user"` plus the CSS
  media query).
- When a house library gains or loses a rendered part, update `web/ROLE-COVERAGE.md`. Keep the
  first-fold answers in `web/JOB.md` true at 1440x900 and 390x844.

## Tests and checks

- Add or update a `node:test` case for each changed pure server function; cover restart
  recovery, receipt integrity and path confinement explicitly.
- Run: `npm test`, `npm run typecheck`, `npm run build`, `npm run e2e` (isolated daemon + fake fx +
  Chromium; covers prompts, approvals, diffs, proofs, replay, files, slash commands and removals),
  reseed if needed, then `npm run roles` and `npm run gate`. Fix the cause; do not relax a check,
  margin or contrast token to go green.
- The render check requires a fresh browser profile per theme/width and expects `data-theme` to
  match the emulated colour scheme; keep the system default ("System") in theme-init.

## Rattle core

- The TypeScript gate is the reference contract. `core/rattle/src/main.rt` reads the receipt path
  from argv[1], prints the verdict word on the first stdout line followed by a summary, and exits
  0; `server/test/gate-core.test.ts` holds it to the same verdict table.
- The installed kernels come from `npm run core:prove` (`scripts/build-rattle-core-proved.sh`):
  Rattle's Bazel proof rules (`rattle_binary`, deps `@rattle//library/std`) check the MIR
  verdict and logic/stdlib/backend theorem chain in the fixed, git-ignored
  `core/rattle-proved-build/` workspace, producing `//:fleet_gate` and `//policy:fleet_policy`
  with their theorems. Both candidates are checked against the TypeScript mirrors first
  (`FLEET_IDE_RATTLE_CORE=<candidate> FLEET_IDE_RATTLE_POLICY=<candidate> node --test
  server/test/gate-core.test.ts server/test/policy-core.test.ts`) and installed only if they
  pass, as `core/build/fleet-gate` + `core/build/fleet-gate.theorem` and
  `core/build/fleet-policy` + `core/build/fleet-policy.theorem` (previous binaries kept as
  `.prev`). Never commit a binary or a mock under `core/build/`. Label it "Bazel-proved Rattle
  verdict", not a theorem about the CLI executable: Rattle's README leaves the self-hosted
  compiler, the AnTT checker implementation and explicitly unproved stdlib modules trusted, and
  parity with the TS mirrors is tested, not proved. When a binary is absent the server/UI say
  `mirror`/`ts`.
- `npm run core:build` still exists for the fast `--unproved` CLI build of both kernels with the
  bundled compiler; anything built that way is "Rattle-built core" without the proof verdict.
- Policy decisions use `server/src/policy.ts` mirroring `core/rattle/policy/policy.rt`; keep
  request fields bounded and fall back to the TS mirror when a binary is missing, invalid or
  input cannot be encoded losslessly.
- Backend migration follows `docs/rattle-backend-plan.md` and ADR 0009. Rattle owns pure
  decisions first: `fleet-gate` and the `fleet-policy` v1 permission slice are adopted;
  remaining policy rules, receipt/recovery and Fleet coordinator kernels wait for their phase
  exits. Rattle is a research preview, not production ready. Add a bounded interface, TS mirror parity table, fallback test and honest
  source label for every new module; keep HTTP/SSE, ACP, process supervision and atomic
  persistence in the TypeScript daemon until the plan's waits clear. No new unproved default and
  no `.rt` binary call from the browser.
