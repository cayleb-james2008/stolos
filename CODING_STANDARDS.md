# Coding standards

These are the local conventions the agent should follow. The gates enforce most of them; the
rest are judgement calls.

## TypeScript (server)

- Run under Node 26 type stripping: no enums, namespaces, parameter properties or decorators; use
  `import type` for type-only imports and keep relative import extensions (`.ts`).
- Keep pure logic in testable functions (`classifyTS`, `parseReceipt`, `previewForTool`,
  `resolveWithin`, `isCheckCommand`, `isSecretWorkspacePath`, etc.) and cover it in
  `server/test/*.test.ts`.
- Receipts are honest: only execute tools that run a verification command count as checks
  (`isCheckTool`/`isCheckCommand` in `tools.ts`; read-only inspection, navigation and mutating
  commands are excluded). Shell commands that write files are recorded as `shell` edits, and a
  write whose bytes match the existing file is not counted as an edit. Prefer ACP tool status
  plus an exit code or failure text; do not count an inspection command as a passing check.
- Validate every path that comes from the client with `resolveWithin` or `expandHome`; reject
  traversal (including symlinked parent directories for files that do not exist yet) and
  non-loopback origins.
- HTTP handlers: mutations require `content-type: application/json`, a loopback Host and an
  allowed Origin. SSE events carry monotonically increasing `seq` per session; `Engine` seeds
  `seq` from the persisted logs so restarts never rewind it.
- The session event log is the durable record: on daemon start, close any open turn or pending
  permission left by the previous process (`connection_lost` / cancelled) so replay is honest.
  Replay reads the full log (never a silent tail cutoff), and appending after a torn last line
  terminates that line first. A structurally invalid `state.json` is quarantined, never
  overwritten; removing a session unlinks its event and fx logs.
- Treat ACP client file writes as untrusted: confine the path and re-check it when a pending
  card is approved, require an active turn, ask in ask mode (auto/full-access follow the mode),
  honor only permission options the engine actually offered, and record the edit once in the
  receipt. `fs/write_text_file` is never a permission bypass. Broadcast removal events without
  writing to a deleted log.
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
  `dispose()` must write no events after shutdown (guarded in `emit`/`broadcast` and the await
  paths). Gate events carry `turnId` alongside the result so the transcript can keep one proof
  per turn.
- The client `fs/read_text_file` handler stays inside the workspace and refuses secret files
  with `isSecretWorkspacePath` (dotenv names, key directories, key/credential extensions and
  credential filenames). Advertise only ACP client capabilities that are implemented (fs read and
  write; no terminal/auth).
- Don't hold credentials or write them to logs. Engine errors are reported to the UI as text, not
  stack traces with environment detail.

## React + Tailwind (web)

- Function components, React 19. Use the screen-layer helpers in `src/ide/` and house primitives
  in `src/components/`. No raw `<button>` in scanned screen files; use the COSS UI `Button`.
- Colours and spacing come from Tailwind token utilities; no literal hex outside `tokens.css`.
  Surfaces are flat: `bg-canvas`, `bg-board`, `bg-surface`, `bg-track`; hairlines from
  `border-hairline`. No `backdrop-blur`, glass fills, glow shadows or gradient button fills.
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
- Build with `npm run core:build` (`scripts/build-rattle-core.sh`) using the bundled bootstrapped
  compiler and standard-library artifacts in `core/rattle-build/`; output goes to the ignored
  `core/build/fleet-gate`. Never commit a mock binary under that path. When absent, the server
  and UI must say `mirror`.
- Rattle's CLI build is run with `--unproved` (as its README specifies without Bazel proofs); call
  the result "Rattle-built core", not a theorem-verified executable.
