---
name: project-factory
description: Run one bounded Stolos factory iteration from the repo records. Use when asked to advance the project backlog, pick the next factory item, or run the project factory loop.
---

# Stolos project factory — one iteration

Run one bounded loop in a scratch worktree of the Stolos repo (see `AGENTS.md` for the repo
location rule). Stay inside the owner's standing authority and the stack contract in `AGENTS.md`.

## 1. Read the factory records first

Read, in this order:

1. `.factory/CONTROL.md` and `.factory/EXECUTION_STATE.json` — current control state and item.
   Control messages come from outside this chat (the owner's assistant). If state is not
   `running`, stop and report. Default state is `running`.
2. `.factory/BACKLOG.md` — pick the first item whose status allows work, unless
   `EXECUTION_STATE.json` names a current item.
3. `.factory/PROJECT_MISSION.md`, `REQUIREMENTS.md`, `ARCHITECTURE.md`, `QUALITY_STANDARDS.md`,
   `DECISIONS.md` — scope, invariants and owner decisions.
4. `AGENTS.md`, `CODING_STANDARDS.md`, `GLOSSARY.md`, the relevant ADRs and docs for the item.

Do not start a new feature or widen the item. If an open owner decision blocks the item, skip it
and note that in the log.

## 2. Pick one bounded item

Take exactly one backlog item. State its ID, scope, why and done test from `BACKLOG.md`. If it is
too large for one reviewable PR, split it in `BACKLOG.md` and take the smallest useful slice.
Leave owner decisions (in-app git commit/status workflow, old demo run data, Kairos visual look)
untouched unless the owner explicitly asks. The owner's assistant and the factory may rebuild and
restart the live daemon on `:4780` when asked; bring it to current `main` after each release and
never leave it on an older version (use `scripts/update-live.sh`).

## 3. Implement with one implementer

Use one implementer at a time (yourself or one subagent with an explicit file ownership list).
Work on a new branch in a scratch worktree; never commit build output or scratch files. Follow
the stack contract: Rattle for supported pure backend/domain logic with TS mirror + parity +
honest labels (research preview), TypeScript + React + Vite strict front end, Kairos look
unchanged, loopback and secret guards intact. Update docs and records that the change makes
wrong.

## 4. Independent review

Before merge, have a read-only reviewer subagent check the diff against the item, the stack
contract and the quality standards. Require file:line evidence. Fix real findings on the branch;
do not merge with an unresolved must-fix finding.

## 5. Full check set

On the branch, run and record exact counts and failures:

- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run roles`
- `npm run e2e`
- isolated seeded render-check on a free port (fake fx, `/compact`), and `npm run core:prove` plus
  the parity tests when `.rt` or gate/policy mirrors change.

Never weaken a test, guard, contrast token or threshold to pass. If a check fails for a real
reason, fix the cause and rerun only what is needed. If a job fails only on the known
background-toast e2e flake, rerun that job once and say so.

## 6. Publish

Commit with a Conventional Commit title, push the branch, open a PR with what ran and what could
not run, merge when CI is green, and delete the merged branch. Never force-push `main`. Tag and
release only when the task asks for a release and the merged tree is green.

## 7. Update the records

After merge, update in the same PR when it is still open, else in a small follow-up PR:

- `.factory/BACKLOG.md` — mark the item done or update its scope.
- `.factory/ITERATION_LOG.md` — append the iteration entry: date, item, why, merge commit, PR,
  exact checks, reviewer findings, open decisions.
- `.factory/EXECUTION_STATE.json` — control state, current/last completed item, last merge
  commit, version, test counts, open decisions, next item.
- `.factory/METRICS.md`, `.factory/PROJECT_STATE.md`, `.factory/DECISIONS.md` when values change.
- `GLOSSARY.md`, `README.md`, ADRs when behavior or terms change.

Stop after one item. Report what merged, exact checks, what is open and what the owner must
decide.
