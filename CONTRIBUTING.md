# Contributing

Stolos is a local coding app: a Node daemon on `127.0.0.1:4780`, a React screen and the `fx`
engine in a sealed box. Read [docs/architecture.md](docs/architecture.md),
[CODING_STANDARDS.md](CODING_STANDARDS.md), [GLOSSARY.md](GLOSSARY.md) and `AGENTS.md` before
changing anything. Decisions are in [docs/adr/](docs/adr/).

## Setup

You need Linux, Node 26, `git`, `curl` (for `install-local.sh` and the launcher), bubblewrap and
passt for the box, and `fx` signed in only to run real agent work. Tests use a stand-in engine.

```sh
npm --prefix web ci     # web dependencies (the server has none)
npm run build           # the screen, into web/dist
npm test                # server tests
npm run test:web        # screen logic tests
npm run typecheck       # web and server TypeScript
npm run flows           # the built screen used like a person would
npm run e2e             # one whole job through the real server, stand-in engine
npm --prefix web audit  # dependency audit
```

Without a built screen, the daemon serves a setup page at `/` that says the web screen is not
built yet. Which browser the checks use is in [docs/development.md](docs/development.md).

## Rules

- Follow [CODING_STANDARDS.md](CODING_STANDARDS.md). Never relax a test or guard to pass it.
- Changes to HTTP handling keep the loopback `Host` rule, so that a present non-loopback Origin is
  rejected.
- No credentials in code, fixtures, logs or screen text. Fixtures use made-up values.
- A behaviour change that later work depends on gets a record in `docs/adr/`.

## Issues and pull requests

Use the issue forms. For a security problem follow `SECURITY.md`; do not post the details in a
public issue.

A pull request solves one small problem. Fill in the template: what changed and why, and the
checks you ran. Say what you could not run. Update the docs and `CHANGELOG.md` when behaviour
changes, and the screenshots when the screen changes.
