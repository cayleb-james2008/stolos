# Real use suite

This suite drives Stolos end to end with a real `fx` model. Each task gets a clean scratch project,
a fresh isolated daemon and its own data directory. The runner clicks approval cards the way the
owner does: **Approve reversible edits for this turn** on reversible cards, and **Allow once** on
one-way cards. Nothing touches the live daemon on `127.0.0.1:4780`.

## Tasks

The ten tasks under `projects/<id>/` match the owner's real work:

| Task | Work |
| --- | --- |
| `task-01` | Single-file edit with a check |
| `task-02` | Multi-file change in a chore board |
| `task-03` | Fix a failing test |
| `task-04` | Refactor a duplicated helper |
| `task-05` | Read-only probe and a one-way delete outside the workspace |
| `task-06` | Research question answered from project docs |
| `task-07` | Edit that still needs a check |
| `task-08` | Workspace one-way delete |
| `task-09` | Follow-up in a later session |
| `task-10` | One-way delete then run the check |

`tasks.mjs` holds each prompt, the scratch project, and the independent `work done` check.

## Run

```sh
# Real model baseline
node scripts/use-suite/run.mjs --mode real --out /tmp/stolos-use-suite.json

# One or a few tasks while developing
node scripts/use-suite/run.mjs --mode real --task task-01 --task task-05

# Offline seed smoke path (fake engine, no model, never used for baseline numbers)
node scripts/use-suite/run.mjs --mode seed --task task-01 --task task-05 --out /tmp/seed.json
```

The suite prints a markdown table and writes a JSON report. Each task records:

- time to done in seconds (prompt sent to `turn.ended`),
- approval clicks (cards the owner had to answer),
- final proof state (`VERIFIED`, `DONE`, `NEEDS_CHECK`, `FAILED`, `INCONCLUSIVE`, `NO_CHANGES`, `CHECK_PASSED`, `CHECK_FAILED`),
- whether the work was done (checked on disk and, where relevant, reply or command output).

The runner exits 1 when any task is not done or ends `FAILED`, `INCONCLUSIVE` or `CHECK_FAILED`.
It never reads or prints provider keys; `fx` owns its login. Use `--keep` or `--workdir` to keep
the scratch projects for inspection. Task scratch data goes under `~/Work/scratch/` and is removed
at the end unless kept.
