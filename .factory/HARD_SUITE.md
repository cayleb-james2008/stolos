# Hard use suite

The committed hard suite lives in `scripts/use-suite-hard/`. Run it with
`node scripts/use-suite-hard/run.mjs --mode real`. It is separate from `scripts/use-suite/`,
imports nothing from it, and has no fake mode: baseline numbers come only from real `fx`.

Six tasks, each a small seeded project plus one owner-shaped prompt. The runner copies a clean
scratch project, sends the prompt, answers approval cards the way the owner does, waits for the
whole autonomy chain (including repair turns), and checks the result independently of the proof
gate with `checks/<id>.mjs` plus a command.

Metrics per task:

- **Time (s)**: prompt sent to the final `turn.ended` in the autonomy chain.
- **Steps**: agent tool steps (`tool.call` events) across the whole chain.
- **Clicks**: approval cards the owner had to answer.
- **First-try pass**: every required check passed on its first run after any baseline, no
  repair was needed, and the independent work-done check passed.
- **Repairs**: a required check that reruns after a failed check before the turn ends. A failed
  baseline or probe check before the first product edit is labeled `baseline` and never counts as
  a repair.
- **Combined checks**: a passing `&&` chain records each part with its own name and result. A
  failed chain names the part when its output identifies it; an unidentifiable or unsplittable
  chain says `chain failed`, names its parts, and credits no part as passed.

## Baseline

Current `main`, 2026-12-21, one full run with the proved `fleet-gate` and `fleet-policy`
binaries installed, real `fx` 0.0.21 with gpt-6-luna (Codex). No external model keys were needed
or read; `fx` owns its login.

| Task | Name | Time (s) | Steps | Clicks | Proof state | First-try pass | Repairs | Work done |
| --- | --- | ---: | ---: | ---: | --- | --- | ---: | --- |
| hard-01 | Feature across server route, shared type and web caller | 29.1 | 10 | 0 | VERIFIED | yes | 0 | yes |
| hard-02 | Fix a failing test across modules | 12.5 | 9 | 0 | VERIFIED | yes | 0 | yes |
| hard-03 | Refactor helper used at four call sites | 16.0 | 6 | 0 | VERIFIED | yes | 0 | yes |
| hard-04 | Rename concept across server, web and docs | 16.2 | 3 | 1 | CHECK_PASSED | yes | 0 | yes |
| hard-05 | Reproduce and fix a pagination bug | 15.0 | 4 | 0 | VERIFIED | no | 1 | yes |
| hard-06 | Migrate config format and update every caller | 34.9 | 9 | 1 | VERIFIED | yes | 0 | yes |

Totals: 6 of 6 done, 5 VERIFIED and 1 CHECK_PASSED, 2 approval clicks, 5 of 6 first-try,
1 repair, 123.7 s total. Under the current metric, hard-05's required repro failure is a baseline
check, so that same run is 6 of 6 first-try with 0 repairs. An earlier full run on the same tree
gave 3 of 6 first-try (hard-02, hard-05, hard-06 needed a repair) and used the TypeScript proof
mirror before `core:prove`. First-try varies with how the model sequences its checks.

## Raw friction notes

- hard-01: 10 steps, 0 clicks in the default Auto mode. In the kept earlier run the model edited
  `test/notes.test.ts` three separate times for one test.
- hard-02: read the modules, fixed `src/discount.js`, ran `npm test` once and passed (9 steps).
  In the earlier run it ran the failing `npm test` first as a baseline, then fixed and passed;
  that baseline run counted as repairs 1 and first-try no.
- hard-03: clean run: write `src/format.js`, edit four callers, `npm test` passed once (6 steps).
- hard-04: 3 steps and 1 click. The model did the whole rename with one one-way shell chain:
  an inline `python3 - <<'PY'` script rewriting six files, then `npm test && npm run typecheck`.
  The proof recorded only one check with the whole script text and no edits, and ended
  `CHECK_PASSED`; the independent work-done check passed. In the earlier run it used
  `edit_file` for each file (13 steps, 51.4 s, VERIFIED) and renamed the package name too.
- hard-05: 4 steps: edit test, `npm test` fails as requested, fix `src/paginate.js`, `npm test`
  passes. First-try no and repairs 1 by design (the repro run); no automatic repair turn.
- hard-06: 9 steps, 1 click: one-way `rm config.ini && npm test` chain approved once. In the
  earlier run `rm config.ini` was a separate one-way step and the first `npm test` failed because
  `cli/cli-config.js` returned `color: "true"` (string) instead of a boolean; the model fixed it
  and reran.
- Every run emitted one host notice for broken skill links from `~/.agents/skills/omarchy*`.

## Ranked friction

1. **An approved one-way inline interpreter chain hides edits and reads as CHECK_PASSED.**
   In hard-04 the model rewrote six files with `python3 - <<'PY'` and appended the checks in one
   approved one-way shell chain. The proof shows one check whose command is the whole Python
   script and zero edits, so the final state is `CHECK_PASSED` although six files changed (the
   work-done check caught the real result). Open: treat inline interpreter/heredoc file writes
   as mutation edits, scan approved chains for mutating interpreter bodies, and do not record the
   whole script as a verification command.
2. **First-try counts a pre-fix baseline check as a repair.** In hard-02's earlier run the model
   ran the failing test first (good debugging), then fixed and passed; the runner reports
   repairs 1 and first-try no. Same shape in hard-05, where the failing run is required by the
   prompt. Open: mark checks before the first edit as baseline/repro and measure first-try from
   the first check after edits, while still recording the repro run.
3. **Combined check commands hide per-check results.** hard-04 combined `npm test && npm run
   typecheck`, and hard-06 combined `rm config.ini && npm test`; gate and runner see one check
   line per chain. A failure in one half is not attributed to that check; failed counts are
   deduped.
4. **Approval clicks are nearly flat under the new Auto default.** Five of six tasks needed 0
   clicks; the only clicks were one-way chains in hard-04 and hard-06. Clicks now measure
   one-way doors, not reversible multi-file work.
5. **Genuine first-try misses and edit churn.** hard-06 missed the boolean type conversion on its
   first test run in the earlier run; hard-01 edited its test file three times; hard-04 made an
   extra `package.json` name edit, then in the final run bypassed edit tools with a script.
6. **Prompt/check alignment gaps found in review.** hard-01 did not state `pinNote` returns the
   transport result; hard-02 rejected fixing the coupon key name instead of `discount.js`;
   hard-03 required a literal named import; hard-04 did not name the `clip-` id prefix; hard-06
   wording said "flat INI" and rejected harmless comments naming `config.ini`. All five were
   fixed in the suite before this record.
7. **Host skill-link noise on every run.** One `Broken skill links` notice names missing
   `~/.agents/skills/omarchy*` entries. It is environment noise, not suite work.
