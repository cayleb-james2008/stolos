# Learning measurement

This folder holds repeat work from the owner's public projects, used to prove that Stolos gets better from
what it learned. Nothing here changes the app. It calls the app as it is.

## What is measured

- Three families of similar work in three projects, taken from public work:
  - `stolos-board`: date labels for board cards, adapted from Stolos `web/src/lib/format.ts` (MIT).
  - `fleet-scripts`: small Python health tools and their error lines, adapted from Fleet `scripts/status.py`
    and `scripts/guard.py` (MIT).
  - `openro-tools`: failed-check names in art reports, adapted from Open-Ro `scripts/art_runlog.py` (MIT).
- Each family has an `early` set in `families.json`: the request, the owner's correction, and the lesson the
  app keeps from that correction. The harness freezes those lessons into the learning-on arm's `learned.json`
  through the app's own `Learned` store. The learning-off arm has no learned rules.
- Each family has `later` jobs that are never shown to the work chats or the agent before they run. Each job is
  one real request in a fresh copy of the family project. Both arms run the same jobs, same model, same settings.
  Only the frozen lessons differ.
- A hidden grader scores each final folder without knowing the arm or run number. Checks are read from the
  grader: `completely right` means every check passed, `checks passed` is the count, `corrections needed` is the
  number of hidden checks still failing (what the owner would have to correct), and `time to done` is wall time
  from the request to the end of the turn.

## Run it

```sh
node scripts/learn-measure.mjs --runs 2 --out /tmp/learn-pilot.json
```

Free model only. The script refuses a model that the bundled catalog does not mark free. If the free limit
runs out, it stops and reports the numbers measured so far. Use `--jobs` or `--family` to select jobs.

The full run described in item 37 is about 20 unseen jobs, three runs per arm (120 runs). The script prints
the estimate at the measured rate.

## Grading rules

Graders run with node's real binary first on `PATH`, `/mise/` removed from the rest of `PATH`, and the host
mise config hidden (`XDG_CONFIG_HOME` points at an empty folder and `MISE_CONFIG_FILE` at a missing file).
