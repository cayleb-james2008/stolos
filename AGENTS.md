# Stolos: notes for agents

Stolos (the app also calls itself Fleet IDE) is a local coding app with its own window. The owner
is Cayleb; the repository is `cayleb-james2008/stolos`. What it should feel like, in his words:
"the frontend complexity of this app should feel like me using the fleet plugin side bar + main
agent coordinator in chat."

Read [README.md](README.md), [docs/architecture.md](docs/architecture.md) and
[CODING_STANDARDS.md](CODING_STANDARDS.md) before you change anything. Words are in
[GLOSSARY.md](GLOSSARY.md), decisions in [docs/adr/](docs/adr/).

## What work is

Something that blocked, misled or slowed a real job, or an open item in `.factory/WORK.md` (on the
owner's computer only). `npm run work` lists the first kind from the app's own log. If there is
nothing, stop: no audits, no features nobody asked for, no rewording of proof or approval text.
Deleting code that is in the way counts as a fix. To work through the list, use the `project-factory`
skill. To send the work out to other chats and check it, read its
[COORDINATOR.md](.agents/skills/project-factory/COORDINATOR.md).

## Rules that are easy to break

- **Never guess from the text of a command** whether it is safe or what it changed. The box limits
  what it can touch, and snapshots show what it did.
- **A result rests on facts.** Only a check that saw exactly the final files counts. Anything
  unknown ends as "not checked".
- **The look is settled:** graphite and paper, the crown without a box, colour only for state. Change
  it only when he asks. Colours come from `web/src/tokens.css`, the rules are in
  [docs/DESIGN.md](docs/DESIGN.md).
- **Fix a lesson at the highest place that works**, in this order: product code, then a check or
  the tool's own answer, then a skill that loads when it fits, and the prompt last. That is pstack's
  `correct` and Matt Pocock's `retro`. Only what the agent must do every time goes next to the
  message (`REMINDER` in `server/src/run/prompt.ts`), and keep it short: small models follow it here.
- **Rattle decides, TypeScript mirrors.** `core/rattle/src/main.rt` and `server/src/verdict.ts`
  change together. Say "proved" only for a binary built by `npm run core:prove`. Never commit one.
- **Security:** the app listens on `127.0.0.1` only. Keys never enter the box, a log, an event or
  an error. Secret-looking names come from `server/src/secret-files.ts`. Read
  [SECURITY.md](SECURITY.md) before you touch `server/src/box*.ts`.
- Every source file stays at about 300 lines or less.

## The live app and your copy

The owner's app runs on `127.0.0.1:4780` with its data in `~/.local/share/fleet-ide/`. Never test
there. `npm run copy -- DIR` starts your own copy with its own port, data and notes.

After a release, bring the live app up to date with `./scripts/update-live.sh`, but not while a run
is working in it. Stop only processes you started, by their PID.

## Commands

| Command | What it does |
| --- | --- |
| `npm --prefix web ci` | Web dependencies. The server has none. |
| `npm test` | Server tests, in a temporary folder that is removed. |
| `npm run test:web` | Screen logic. |
| `npm run typecheck` | Web and server. |
| `npm run build` | The screen, into `web/dist`. |
| `npm run flows` | The built screen, used like a person would. |
| `npm run e2e` | One whole job through the real server with a stand-in for `fx`. |
| `npm run shots` | Pictures of every screen state; fails on layout faults. |
| `npm run smoke` | One small job with a real model. Never in CI. |
| `npm run copy -- DIR` | A second app to try things in: own port, data and notes, a free model. |
| `npm run work` | What went wrong in real runs lately. |

## Publishing

Work on a branch in a worktree under `~/Work/scratch/`. One pull request solves one problem and
updates the documents it makes wrong. Run the tests, typecheck, build, flows and e2e. Have someone
who did not write it read the change. Merge when CI is green, then delete the branch and the
worktree. For a release, bump the version in `package.json`, `web/package.json` with its lock file
and `server/src/version.ts`, add it to `CHANGELOG.md`, and tag it. Never force-push. Commit no
build output, logs, pictures of real work, private paths or secrets.
