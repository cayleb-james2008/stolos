# Hard use suite

This suite drives six harder, owner-shaped tasks in Stolos end to end with a real `fx` model.
Each task gets a clean scratch project, a fresh isolated daemon and its own data directory. The
runner answers approval cards the way the owner does: **Approve reversible edits for this turn**
on reversible cards, and **Allow once** on one-way cards. Nothing touches the live daemon on
`127.0.0.1:4780`.

The suite is separate from `scripts/use-suite/`; it does not import or edit it.

## Tasks

| Task | Work |
| --- | --- |
| `hard-01` | Add a feature across server route, shared type and web caller, with a test |
| `hard-02` | Fix a failing test that needs reading several modules |
| `hard-03` | Refactor a helper used at four call sites without breaking the suite |
| `hard-04` | Rename a concept across server, web, tests and docs, keep typecheck green |
| `hard-05` | Reproduce a bug with a test of its own, then fix it |
| `hard-06` | Migrate a config format, update every caller, then run the check |

`tasks.mjs` holds each prompt, the scratch project, the expected check commands and the
independent `work done` check (`checks/<id>.mjs` plus a command).

## Run

```sh
# Real model run of all six tasks
node scripts/use-suite-hard/run.mjs --mode real --out /tmp/stolos-hard-suite.json

# One or a few tasks
node scripts/use-suite-hard/run.mjs --mode real --task hard-01 --task hard-05

# Keep scratch projects for inspection
node scripts/use-suite-hard/run.mjs --mode real --keep
```

There is no offline fake mode: baseline numbers come only from real `fx`. The runner prints a
markdown table and writes a JSON report. Each task records:

- total time to done in seconds (prompt sent to the final `turn.ended` in the autonomy chain),
- steps (tool steps across the whole chain),
- approval clicks (cards the owner had to answer),
- final proof state,
- first-try pass (every required check passed on its first run after any baseline and no repair was needed),
- repairs (a required check that reruns after a failed check before the turn ends; failed baseline
  or probe checks before the first product edit are labeled `baseline` and never count),
- combined checks (a passing `&&` chain records each part by name; a failed chain names the part
  its output identifies; an unidentifiable or unsplittable chain is recorded as `chain failed`
  naming its parts and credits no part as passed),
- whether the work is done (checked independently on disk by `verify.mjs` and `checks/`).

The runner exits 1 when any task is not done, times out, or ends `FAILED`, `INCONCLUSIVE`,
`CHECK_FAILED` or `NOT VERIFIED`. It never reads or prints provider keys; `fx` owns its login.
Scratch data goes under `~/Work/scratch/` and is removed at the end unless `--keep` or
`--workdir` is given.
