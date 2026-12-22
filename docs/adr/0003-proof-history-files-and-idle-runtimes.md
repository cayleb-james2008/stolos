# ADR 0003 — Per-turn proof history, workspace files preview and idle engine eviction

- Date: 2026-12-18
- Status: Partly superseded by 0013: per-turn proof cards and the files view are gone; the read-only file routes and idle eviction stay

## Context

The first full product loop put the proof on the run header only, so a new turn replaced the
previous turn's verdict and older receipts were visible only in the raw event log. Approval
cards and tool cards truncated diffs/parameters/outputs without a way to expand them, which
undercut the promise that nothing is edited without review. There was also no way to inspect
the workspace from the app, engine config options beyond model/provider/mode (such as reasoning
effort) and advertised slash commands were ignored, and idle runs kept one fx child alive per
open window.

## Decision

- **Per-turn proofs**: the engine emits gate events with `{ result, turnId }`. The transcript
  reducer keeps a `proof` item for every gate event (old logs without `turnId` still render),
  and the chat renders each turn's proof card in place with a FocusSheet opening the full
  receipt. The header and right rail keep tracking the latest verdict.
- **Reviewable approvals**: `DiffView` takes `maxLines` as a default and adds "Show all N lines"
  or "Show preview (N lines)" / "Collapse diff" inside the existing scrollable height, keeping the
  server-trim notice visible when truncated; approval cards show the path, counts and expandable
  diff. Tool parameters and results expand past their preview cap on demand.
- **Read-only workspace files**: `GET /api/projects/:id/files` and `/file` resolve paths with
  `resolveWithin(project.path, …)`, reject hidden relative segments in both the requested path
  and the resolved path (after symlink resolution), skip escaping symlinks, return a 512 KB text
  preview with UTF-8/binary detection, and never write. The run header's workspace path opens a
  FocusSheet with folder navigation and file preview.
- **Engine capabilities surfaced**: Settings lists every config option the engine advertises
  (including reasoning effort). The composer's `/` menu merges built-in `/compact` and
  `/rename` (routed to their session endpoints) with `transcript.commands` from the engine.
- **Idle eviction**: after `FLEET_IDE_IDLE_MS` (default 15 minutes, 0 disables) an idle runtime
  with no turn, pending permission or in-flight engine call (`setConfig`, `compact`, `rename`
  hold a busy count) closes its fx child silently; timers are bound to their runtime and
  connection so a closing runtime cannot evict the next one. The next prompt resumes the stored fx
  session. Detach never sends fx `session/close` (real fx returns "Session not found" for a
  closed session on resume); only explicit session/workspace removal sends `session/close`
  (spawning a short-lived fx process when that session is already offline/evicted). If
  `session/resume` fails with session-not-found, the engine creates a fresh fx session, stores
  its id, and emits a warning notice when the run already had turns. `emit`/`broadcast` are
  no-ops after `dispose()` and connection handlers are bound to their own connection. The client
  ignores stale session-open responses/removals and shows a toast when a background run needs
  approval.
- **Regression bar**: `npm run e2e` boots an isolated daemon with `server/test/fixtures/fake-fx.mjs`
  and drives Chromium through the real user path (workspace, run, prompt, keyboard approval,
  VERIFIED, proof sheet, reload replay, files sheet, long-diff expansion, NEEDS_CHECK, slash
  commands, two-window sync, run and workspace removal).

## Consequences

- Old session logs remain readable: gate events without `turnId` still produce proof cards.
- The workspace files UI is read-only and bounded; future editing belongs in an explicit
  approval-gated surface rather than this API.
- Idle eviction keeps the "allow for this session" write grant in memory while freeing the child
  process and tool payload map; a daemon restart still drops it.
- The E2E fixture grows a `/long-write` trigger so the large-diff review path stays tested.
