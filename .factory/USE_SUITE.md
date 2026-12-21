# Use suite

The committed suite lives in `scripts/use-suite/`. Run it with
`node scripts/use-suite/run.mjs --mode real`. `--mode seed` is the offline smoke path only; baseline
numbers come from real `fx`.

## Baseline

Current `main`, 2026-12-21, real `fx` 0.0.21 with gpt-6-luna (Codex). One full run, ten tasks.

| Task | Work | Time (s) | Approval clicks | Proof state | Work done |
| --- | --- | ---: | ---: | --- | --- |
| task-01 | Single-file edit with check | 15.5 | 1 | VERIFIED | yes |
| task-02 | Multi-file change in chore board | 37.6 | 2 | VERIFIED | yes |
| task-03 | Fix a failing test | 17.4 | 1 | VERIFIED | yes |
| task-04 | Refactor duplicated helper | 25.0 | 1 | VERIFIED | yes |
| task-05 | Read-only probe and outside delete | 9.2 | 2 | DONE | yes |
| task-06 | Research question from project docs | 5.9 | 0 | NO_CHANGES | yes |
| task-07 | Edit that still needs a check | 4.8 | 1 | NEEDS_CHECK | yes |
| task-08 | Workspace one-way delete | 4.8 | 1 | DONE | yes |
| task-09 | Follow-up in a later session | 42.3 | 2 | VERIFIED | yes |
| task-10 | One-way delete then run the check | 17.7 | 1 | DONE | yes |

Totals: 13 approval clicks, 10 of 10 tasks done, no `FAILED`, `INCONCLUSIVE` or lost work.
Reversible turn grants covered multi-file edits and their checks in one click. Task-07 ended
`NEEDS_CHECK` as expected because the owner asked for no commands.

Checks use the same metric as the hard suite: a failed check before the first product edit is
labeled `baseline` and never counts as a repair; a repair is a check that reruns after a failed
check before the turn ends; a passing `&&` chain records each part by name, a failed chain names
the part its output identifies, and an unidentifiable or unsplittable chain says `chain failed`
and credits no part as passed. Tasks without a required check (task-05 to task-08) are first-try
unless a failed check or repair occurs.

## Ranked friction (open items)

1. **Wrong proof when a check runs inside an approved one-way shell chain.** In task-10 the owner
   asks to remove a legacy file and run `npm test`. The agent runs both in one chain, the chain is
   approved one-way, and the proof ends `DONE` with "Done and recorded, nothing to check." The
   receipt records one shell edit and no check, even though the tests ran and passed. Open: scan an
   approved chain for allowlisted verification commands, record that check and its result, and do
   not call the turn "nothing to check"; if the chain cannot be verified, end with `NEEDS_CHECK`.
2. **Harmless read-only probes still ask one-way and appear as edits.** In task-02 and task-05 the
   agent's workspace probes used several read-only steps, headings and existence checks in one
   shell command, and both were classified one-way. Task-05 asked for one quick read-only probe and
   needed two clicks instead of one. Task-02's proof counted the probe as a shell edit, so the
   Changes view shows work that changed nothing. Open: cover common read-only probe shapes
   (simple `;` lists, `printf`/`echo` headings, `stat`/`test` checks) as read-only, never as edits,
   so they cost no click and never inflate the proof.
3. **Follow-up sessions repeat the approval and setup cost.** Task-09 took 42.3 seconds and two
   clicks for one small function plus one test across two sessions, the slowest task in the run.
   Each new session asked for its own reversible turn grant and re-inspected the project. Open:
   decide whether a follow-up session in the same workspace should reuse the previous reversible
   grant, and check where the second-session time goes.
