# ADR 0004 — Honest proof, run changes and turn recovery

- Date: 2026-12-19
- Status: Superseded by 0013

## Context

A real fx run exposed that the proof gate could be satisfied without verifying anything: the
agent wrote a file whose bytes were already identical (fx reported "No changes"), then ran
`cat hello.txt`, and the gate reported `VERIFIED` (1 edit, 1 check, exit code unknown). Read-only
inspection commands and navigation were counted as checks, shell commands that write files were
invisible to the receipt, and pending permissions could outlive a turn. The review loop also had
no consolidated view of what a run changed, approval cards hid the shell working folder, plan
updates ignored entry status, and the client advertised ACP terminal/auth capabilities it did not
implement. Switching viewed runs also closed the previous runtime, which could race a turn in
another window.

## Decision

- **Checks mean verification.** `isCheckCommand`/`isCheckTool` in `server/src/tools.ts` classify
  shell commands with an allow-list of verification tools and script tasks; unknown commands,
  version/help flags, navigation, read-only inspection (`cat`, `ls`, `grep`, `rg`, `sed`,
  `git status/log/diff` except `git diff --check/--exit-code`) and file-mutating commands do not
  count. Package flags that take values are parsed (`pnpm -C web install`), `exec`/`x`/`dlx`
  and `npx` resolve their target (`prettier --write` is a mutation, `prettier --check` a check),
  `poetry`/`uv`/`pipenv` installs are mutations, `tsc` (bare too) verifies and `cargo +nightly`
  skips the toolchain token; shell `-c`, here-strings `<<<`, heredoc bodies (attached to the
  declaring segment) and command substitutions/backticks/`eval` are evaluated recursively. A
  shell command that writes files — including a failed command that partially wrote — is recorded
  as a `shell` edit so the turn cannot be `NO_CHANGES`. A write that leaves an existing file
  byte-identical is not an edit (`DiffPreview.changed`, exact `before !== after` or a new file); a
  preview is only trusted when computed while the tool was still `pending` (late `rawInput` on
  `in_progress` or completion updates is treated as changed) so a real edit is never dropped.
  A failed tool status always fails; a completed tool with no exit code fails only on the last
  non-empty output line when it is an anchored terminal status (``exit code 2``,
  ``Command exited with non-zero status 1``), never on mid-output prose.
- **Run changes sheet.** `web/src/lib/changes.ts` groups completed tool diff previews with the
  edit paths from turn receipts; the header's Changes trigger opens `RunChanges` in a FocusSheet
  with each file's diffs (or a note when a shell write has no preview). A client
  `fs/write_text_file` reuses the engine's pending edit tool card for the same path when one
  exists, merging the fs content into a path-only card and computing/storing its diff; otherwise
  it emits one synthetic tool card. Either way one write is one card and one diff.
- **Review details.** Approval cards show the tool's working folder (`Runs in`, home masked in
  both text and title); plan entries render completed / in progress / pending states.
- **Turn recovery.** `finishTurn` and `finishBrokenTurn` cancel and resolve any permission still
  pending when the turn ends; the reducer also clears permissions on `turn.ended`. Cancelling a
  turn arms a grace timer (`cancelGraceMs`, default 15 s, `FLEET_IDE_CANCEL_GRACE_MS`); if fx
  ignores `session/cancel` the turn is finished as cancelled, the child detached with a notice,
  and the next prompt resumes the run. Automatic `session_info_update` titles only bump
  `updatedAt` when the title actually changes (an explicit rename still updates it).
- **Trust boundary.** The engine's `fs/read_text_file` refuses secret workspace paths
  (`isSecretWorkspacePath`: dotenv names, key directories including `.git`, key/credential
  extensions and credential filenames) on both the requested lexical path and the resolved
  target, so a secret-named symlink to a visible file is blocked. The ACP initialize capabilities
  advertise only file read/write, not terminal or auth. Switching viewed runs calls `/close`
  with `onlyIfIdle: true`: the server detaches the old child only when it has no active turn,
  pending permission or in-flight call, so a turn running in another window is never cancelled
  (a run waiting on approval stays alive until answered; idle eviction reclaims the rest). A
  failed attach shows a toast instead of being swallowed, and a background approval toast has an
  **Open run** action.

## Consequences

- A run that edits then only inspects files now ends `NEEDS_CHECK`, and a no-op write plus
  inspection ends `NO_CHANGES` — honest, even when an agent asks for "cat" as proof or runs
  `node --version` after an edit.
- Existing receipts and Rattle parity are unchanged: the core still classifies the same receipt
  format; only what the engine chooses to record changed. The regression bar is
  `server/test/tools.test.ts` (check/mutation classification, exit text parsing, secret paths),
  `server/test/changes.test.ts`, engine tests for inspection-only, no-op, late-`rawInput` (both
  completion and in-progress updates), failing-check, failed-status-with-zero-exit, shell-write,
  failed shell-write, secret-read, secret-symlink, path-only fs write card merge,
  stale-permission, cancel-grace and only-idle detach turns, and the full-stack e2e suite (plan
  status, changes sheet, cwd line, background toast action).
