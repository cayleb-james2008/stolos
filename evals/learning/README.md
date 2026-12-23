# Learning measurement

This folder holds repeat work from the owner's public projects, used to prove that Stolos gets better from
what it learned. Nothing here changes the app. It calls the app as it is.

## What is measured

- Three families of similar work in three projects, taken from public work:
  - `stolos-board`: date labels for board cards, adapted from Stolos `web/src/lib/format.ts` (MIT).
  - `fleet-scripts`: small Python health tools and their error lines, adapted from Fleet's status and guard
    tools (MIT).
  - `openro-tools`: failed-check names in art reports, adapted from Open-Ro's art run log tool (MIT).
- Each family has an `early` set in `families.json`: the request, the owner's correction, and the lesson the
  app keeps from that correction. The harness freezes those lessons into the learning-on arm's `learned.json`
  through the app's own `Learned` store. The learning-off arm has no learned rules.
- Each family has `later` jobs that are never shown to the work chats or the agent before they run. Each job is
  one real request in a fresh copy of the family project. Both arms run the same jobs, same model, same settings.
  Only the frozen lessons differ. There are 20 unseen later jobs in total: 16 small and 4 large, spread over the
  three families. `size` marks how many files a job touches.
- A hidden grader scores each final folder without knowing the arm or run number. Checks are read from the
  grader: `completely right` means every check passed, `checks passed` is the count, `corrections needed` is the
  number of hidden checks still failing (what the owner would have to correct), and `time to done` is wall time
  from the request to the end of the turn.

## Run it

```sh
npm run learn:measure              # 20 jobs, 3 runs per arm, saved to evals/learning/results.json
npm run learn:measure -- --batch 10 # at most 10 new runs; run again to carry on
```

The whole run is 20 unseen jobs, three runs per arm (120 runs). `npm run learn:measure` runs the whole set.
`--out FILE` saves somewhere else (for example a fresh file), `--jobs` or `--family` select jobs, and
`--batch N` stops after N new runs. Every finished run is graded blind and saved to the results file at once.
Running the same command again reads the results file, keeps the finished runs and does only the runs still
missing. A stopped batch or a free-model limit does not lose finished runs or spend the limit twice. Use
`--keep` to keep the temporary project folders.

Free model only. The script refuses a model that the bundled catalog does not mark free. If the free limit
runs out, or the model changes, it stops and reports the numbers measured so far (exit code 2). A batch stop
with runs left exits with code 4.

## The results file

`evals/learning/results.json` is plain JSON and can be read by anyone with a text editor:

- `summary`: totals for both arms (`off` and `on`), with `right` (completely right runs), `rightPct`,
  `passed`/`total` hidden checks, `corrections`, `seconds`, `avgSeconds` and `errors`. `deltaRightPoints` is
  the points gap in completely right runs, `correctionsChangePct` is the change in corrections, and `lostJobs`
  lists jobs that were completely right at least once with learning off and not right at least once with
  learning on. `pendingRuns` and `complete` show whether the full set is finished.
- `runs`: one entry per finished run with `jobId`, `familyId`, `arm`, `rep`, `seconds`, `word`, `line`, the
  model, `checks` (each hidden check and its result), `passed`, `total`, `right` and `corrections`.
- `startedAt` and `updatedAt`: when the run started and when the file was last written.

## Grading rules

Graders run with node's real binary first on `PATH`, `/mise/` removed from the rest of `PATH`, and the host
mise config hidden (`XDG_CONFIG_HOME` points at an empty folder and `MISE_CONFIG_FILE` at a missing file).
