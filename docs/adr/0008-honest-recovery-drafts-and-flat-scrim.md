# ADR 0008 — Honest recovery, kept drafts, finish notices and flat overlays

- Date: 2026-12-19
- Status: Partly superseded by 0013: the old screen parts are gone; open steps still end as failed after a restart

## Context

A product pass over the v0.1.1 screen and engine found four defects that undercut the promises
"see what Fleet is doing", "nothing typed is lost" and the flat Night Press / Day Press design:

- A tool step could stay `pending` or `in_progress` in the session log forever. `fake-fx`'s
  `/permission-then-end` (a pending shell tool whose turn ends) and any daemon restart mid-tool
  replayed as a permanent "Running" card next to an idle or interrupted header. The in-memory
  runtime also did not fail open tools on connection exit, close, or cancel grace.
- `App.tsx` saved the draft only when switching to a different run. Re-clicking the active run
  or receiving the SSE `hello` reconnect reset the draft to the stored per-run value (often
  empty) and cleared attached images, losing user input on a routine reconnect.
- A turn finishing in a run that was not on screen only flipped its sidebar dot back to idle;
  there was no proof notification or shortcut back like the background approval toast.
- On phones the sessions drawer stayed open after choosing a run, project or menu action.
- Overlays broke the flat visual system: `morphing-dialog.tsx` used `backdrop-blur-xs` with
  hardcoded `bg-white/40`/`bg-black/40`, `dialog.tsx` used `bg-black/80`, the drawer used
  `bg-black/40`, and `.tone-raised` used a gradient. AGENTS requires flat surfaces, no blur and
  all colour from `tokens.css` (owner's 2026-12-18 direction: no glossy/glassy shine).

## Decision

- **Open tool steps end failed, not running.** `server/src/tool-recovery.ts` provides pure helpers
  (`isOpenToolStatus`, `failOpenTool`, `openToolsFromEvents`). A tool still `pending`/`in_progress`
  when its turn ends becomes `failed` with a truthful text content reason: normal turn end
  ("The turn ended before this step finished."), cancel ("...cancelled..."), connection exit/close
  ("The engine disconnected before this step finished."), or restart recovery ("Fleet restarted
  before this step finished."). The synthetic client fs write already failed by
  `resolvePendingPermissions` is skipped to avoid double events. Receipts, checks, edits and gate
  verdicts are unchanged: an unfinished step was never a check or edit. On daemon start,
  `recoverInterrupted()` reads the latest persisted tool state per id from the session log and
  emits a failed `tool.update` for every open one, including a stale idle session with an abandoned
  open card; completed/failed tools are untouched, `seq` stays monotonic, and a stale idle session
  keeps its `updatedAt` so a restart does not reorder the sidebar.
- **The active draft and images survive reopen/reconnect.** `openSessionInner` saves the current
  draft for the previous session unconditionally and skips resetting draft/draftImages when the
  same session is reopened, while still refreshing the transcript and config. Switching to a
  different run keeps per-run text drafts and clears images as before.
- **Finished background runs announce their proof.** On a `gate` SSE event for a session that is
  not the active one, the screen shows a toast with a stable id per turn
  (`gate:<sessionId>:<turnId>`), the title (or "Run" if the local session list has not caught
  up yet) and verdict label, the summary, and an **Open run** action using the same stale-open
  handling as the approval toast. Active-run proofs do not toast.
- **Compact FocusSheet can be dismissed.** `FocusSheet` uses the Vaul drawer below 768px (the
  same range where the compact `TopBar` replaces the desktop sidebar), controls its open state,
  and exposes an optional `Slots.dismiss`; `TopBar` wraps every compact Sidebar navigation/action
  to dismiss the drawer before opening the chosen run, project or dialog. Desktop MorphingDialog
  behavior at 768px and wider is unchanged.
- **Flat overlay scrim token.** `tokens.css` defines `--scrim` for light and dark (and the
  prefers-color-scheme dark block) and maps `--color-scrim`; `morphing-dialog`, `dialog` and the
  compact drawer overlay (<768px) use `bg-scrim` with no blur, and `.tone-raised` is flat
  `background: var(--surface)`.

## Consequences

- A crashed, cancelled or restarted run never leaves a live-looking "Running" card; replay shows
  the failed step with its reason next to an honest turn end. Existing logs with open tools are
  repaired once on the next daemon start.
- Typing a prompt and stepping away, clicking the active run or losing the daemon connection does
  not discard the text or attached images.
- Background work is visible: a finished proof toast names the verdict and opens the run in one
  click.
- Overlays stay flat in both themes and read colour only from tokens.
- Regression bar: `server/test/tool-honesty.test.ts` (permission-then-end replay, cancel with
  pending tool, restart recovery with open/completed/stale tools and monotonic seq),
  `server/test/reduce.test.ts` (unchanged reducer contract), and `web/scripts/e2e.mjs` (active-run
  draft + image survival after the reopen round trip, reconnect draft after the reopen round trip,
  background proof toast + Open run, phone and narrow-tablet drawer dismiss with the chosen run
  verified open, deterministic workspace-removal wait). Existing proof/persistence/confinement tests
  stay green.

## Deferred, with reasons

- A git status/commit workflow in the app, cross-run transcript search, whole-log paging, bundle
  code-splitting and `tone-raised` alternatives are tracked in the iter roadmap / vault Next. The
  first changes the trust boundary and needs an owner decision; the others lack measured pressure
  or are structural.
- The live daemon on `127.0.0.1:4780` is not rebuilt or restarted by this change; server/UI changes
  land on `main` via PR and CI, and the live service picks them up when the owner asks.

### Updated (2026-12-20): implemented since this ADR

The deferred list above is the 2026-12-19 status and stays as history. Since then:

- **Cross-run transcript search shipped in v0.3.0:** `GET /api/search/runs`, the This run / All
  runs toggle and grouped results (`server/src/run-search.ts`, e2e coverage).
- **Whole-log paging shipped in v0.3.0:** newest 300 compacted events first plus **Load earlier
  history** (`server/src/session-paging-http.ts`, e2e coverage).
- **Bundle code-splitting shipped in v0.3.0:** `React.lazy`/`Suspense` load secondary dialogs,
  sheet bodies and the active-run shell on demand (main JS ~1,076 -> ~542 kB raw); the main chunk
  still exceeds the 500 kB warning threshold.
- A git status/commit workflow in the app and `tone-raised` alternatives remain deferred/tracked.
  The live-daemon boundary above is unchanged.
