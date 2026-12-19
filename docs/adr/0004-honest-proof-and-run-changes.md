# ADR 0004 — Honest proof, run changes and turn recovery

- Date: 2026-12-19
- Status: accepted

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
  shell commands. Verification commands (tests, build, lint, typecheck, scripts, assertions)
  count; read-only inspection (`cat`, `ls`, `grep`, `rg`, `sed`, `git status/log/diff` except
  `git diff --check/--exit-code`), navigation and file-mutating commands do not. A shell command
  that writes files is recorded as a `shell` edit so the turn cannot be `NO_CHANGES`. A write that
  leaves an existing file byte-identical is not an edit (`DiffPreview.created` separates a new
  empty file from a no-op). A completed tool with no exit code still fails when its text reports
  a non-zero exit.
- **Run changes sheet.** `web/src/lib/changes.ts` groups completed tool diff previews with the
  edit paths from turn receipts; the header's Changes trigger opens `RunChanges` in a FocusSheet
  with each file's diffs (or a note when a shell write has no preview).
- **Review details.** Approval cards show the tool's working folder (`Runs in`, home masked);
  plan entries render completed / in progress / pending states.
- **Turn recovery.** `finishTurn` and `finishBrokenTurn` cancel and resolve any permission still
  pending when the turn ends; the reducer also clears permissions on `turn.ended`. Cancelling a
  turn arms a grace timer (`cancelGraceMs`, default 15 s, `FLEET_IDE_CANCEL_GRACE_MS`); if fx
  ignores `session/cancel` the turn is finished as cancelled, the child detached with a notice,
  and the next prompt resumes the run. Changing a run title only bumps `updatedAt` when the title
  actually changes.
- **Trust boundary.** The engine's `fs/read_text_file` refuses secret workspace paths
  (`isSecretWorkspacePath`: dotenv names, key directories, key/credential extensions and
  credential filenames). The ACP initialize capabilities advertise only file read/write, not
  terminal or auth. Switching viewed runs no longer calls `/close`; idle eviction reclaims the
  child. A failed attach shows a toast instead of being swallowed, and a background approval
  toast has an **Open run** action.

## Consequences

- A run that edits then only inspects files now ends `NEEDS_CHECK`, and a no-op write plus
  inspection ends `NO_CHANGES` — honest, even when an agent asks for "cat" as proof.
- Existing receipts and Rattle parity are unchanged: the core still classifies the same receipt
  format; only what the engine chooses to record changed. The regression bar is
  `server/test/tools.test.ts` plus engine tests for inspection-only, no-op, failing-check,
  shell-write, secret-read, stale-permission and cancel-grace turns, and the full-stack e2e suite
  (plan status, changes sheet, cwd line, background toast action).
