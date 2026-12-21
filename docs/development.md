# Development

## Setup and checks

```sh
npm --prefix web ci         # web dependencies (the server has none)
npm test                    # server unit tests, node --test
npm run typecheck           # web + server TypeScript
npm run build               # Vite build to web/dist
npm run roles               # house library role coverage
npm run e2e                 # build + isolated daemon with a fake fx + Chromium, full user path
npm run smoke:fx            # optional local real-fx smoke (never run in CI)
npm run seed                # create a demo run through the live API
npm run gate                # render check against a seeded daemon on :4780 (screenshots in web/.shots/)
```

`npm run smoke:fx` is optional and local. It starts an isolated daemon on a free loopback port
with a temp workspace under `~/Work/scratch`, sends one no-tool prompt to the real `fx` binary
(`FLEET_IDE_FX` or the standard lookup), and prints the result. It is never run in CI, skips
cleanly when `fx` is missing, and does not touch the daemon on `:4780`, `web/dist` or vault
notes. A logged-out `fx` fails with the `fx` login error.

CI runs the unit tests, typecheck, build, role coverage, a gitleaks secret scan, the browser
suite and the render check on pushes to `main` and on pull requests. See
[CONTRIBUTING.md](../CONTRIBUTING.md) and [AGENTS.md](../AGENTS.md) for the rules the checks
enforce. Coding rules are in [CODING_STANDARDS.md](../CODING_STANDARDS.md).

## Rattle core builds

`npm run core:build` builds the unproved CLI binaries. `npm run core:prove` builds both kernels
through Rattle's Bazel proof rules and checks parity with the TypeScript mirrors before
installing them. See [Rattle backend](rattle.md) and
[Rattle backend plan](rattle-backend-plan.md).

## Design and decisions

Design context lives in [DESIGN.md](DESIGN.md). Architecture decision records are in
[docs/adr/](adr/). Keep the README true today and update these docs with any change that makes
them wrong.
