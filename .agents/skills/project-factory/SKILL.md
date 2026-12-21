---
name: project-factory
description: Run one bounded Stolos factory iteration from the repo records. Use when asked to advance the project backlog, pick the next factory item, or run the project factory loop.
---

# Stolos project factory — one iteration

Run one bounded loop in a scratch worktree of the Stolos repo (see `AGENTS.md` for the repo
location rule). Stay inside the owner's standing authority and the stack contract in `AGENTS.md`.

## 1. Read the records in seconds

1. `.factory/CONTROL.md` — control channel and boundaries.
2. `.factory/EXECUTION_STATE.json` — control state, current item, version, open decisions,
   next item and live-app version. If state is not `running`, stop and report. Default is
   `running`.
3. `.factory/BACKLOG.md` — open items only. Pick the current item from state, else the first
   open item.
4. `.factory/LOG.md` — short history.
5. `AGENTS.md`, `CODING_STANDARDS.md`, `GLOSSARY.md` and the relevant ADRs/docs for the item.

Do not start a new feature or widen the item. If an open owner decision blocks the item, skip it
and note it in the log.

## 2. Pick one bounded item

Take exactly one backlog item. State its ID, scope, why and done test. If it is too large for one
reviewable PR, split it in `BACKLOG.md` and take the smallest useful slice.

Standing duties: routine dependency bumps (patch/minor updates and lockfile refreshes) are the
factory's job under Cayleb's name, done in normal PRs. Dependabot stays enabled only for security
alerts and security updates. The owner's assistant and the factory may rebuild and restart the
live daemon on `:4780` when asked, and must bring it to current `main` after each release
(`scripts/update-live.sh`, which rebuilds the proved gate and policy binaries before restart). Do not touch the in-app git commit/status workflow, old demo run
data, or the Kairos look unless the owner asks.

## 3. Implement with one implementer

Use one implementer at a time (yourself or one subagent with an explicit file ownership list).
Work on a new branch in a scratch worktree; never commit build output, logs, caches, scratch
files or secrets. Follow the stack contract: Rattle for supported pure backend/domain logic with
TS mirror + parity + honest labels (research preview), TypeScript + React + Vite strict front
end, Kairos look unchanged, loopback and secret guards intact. Update docs and records that the
change makes wrong.

## 4. Independent review

Before merge, have a read-only reviewer subagent check the diff against the item, the stack
contract and `AGENTS.md`. Require file:line evidence. Fix real findings on the branch; do not
merge with an unresolved must-fix finding.

## 5. Checks

On the branch run `npm test`, `npm run typecheck`, `npm run build`, `npm run roles`, `npm run e2e`
and an isolated seeded render-check on a free port (fake `fx`, `/compact`). When `.rt`, gate/policy
mirrors or receipts change, also run `npm run core:prove` and both parity tables. Never weaken a
test, guard, contrast token or threshold to pass. If a job fails for a real reason, fix the cause
and rerun only what is needed. If it fails only on the known background-toast e2e flake, rerun
that job once and say so. Report pass/fail and any failures; do not copy counts into records.

## 6. Publish

One feature PR per item: include the item, code/docs, and its record update in the same PR. Do
not open records-only closeout PRs. Commit with a Conventional Commit title, push the branch, open
a PR with what ran and what could not run, merge when CI is green, and delete the merged branch.
Never force-push `main` or rewrite shared history. Tag and release only when asked.

## 7. Update the records in the same PR

Keep `.factory/` to what the next iteration needs, readable in seconds:

- `.factory/BACKLOG.md` — remove the completed item (archive detail outside the repo if useful).
- `.factory/LOG.md` — add one or two lines for the item.
- `.factory/EXECUTION_STATE.json` — update control state, current item, version, open decisions,
  next item and the live-app version line.
- `.factory/CONTROL.md` — change only when a boundary or control rule changes; do not append
  progress paragraphs.
- `GLOSSARY.md`, `README.md`, ADRs when behavior or terms change.

Never copy merge hashes, PR numbers, CI run ids, test counts or line counts into repo files;
git and GitHub already hold them. Do not keep line-count or copied-metric fields in records or
standards.

Stop after one item. Report what merged, checks passed or failed, and what is open for the owner.
