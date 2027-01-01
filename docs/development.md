# Development

## Setup and checks

```sh
npm --prefix web ci         # web dependencies (the server has none)
npm test                    # server tests; add -- server/test/x.test.ts for one file
npm run test:web            # screen logic tests
npm run typecheck           # web and server TypeScript
npm run build               # Vite build to web/dist
npm run flows               # the built screen used like a person would, against made-up runs
npm run e2e                 # one whole job through the real server; only fx is a stand-in
npm run shots               # pictures of every screen state, light and dark; fails on layout faults
npm run smoke               # one small job with a real model; never run in CI
npm run copy -- DIR         # a second app to click through: own port, data and notes in DIR, a free model
npm run work                # what went wrong in the real runs of the last days
```

The chats in OpenCode are tested against a stand-in server made from the real answers (`server/test/opencode-kit.ts`); no test
may reach yours. The box tests need `bwrap` and `pasta` and skip, saying so, when they are missing. The browser
checks use `/usr/lib/chromium/chromium` when it is there, otherwise the browser that
`web/node_modules/.bin/playwright-core install chromium` downloads; `CHROMIUM` picks another. To
look at one made-up run by hand: `npm run build && node web/scripts/fixture-server.mjs big-job`.

To try a change, use `npm run copy -- DIR`, never the app you work with. It listens on port 4797, or the next free one,
(`FLEET_IDE_PORT` picks another), and the same `DIR` again goes on where you left it. Started without a
notes folder of its own, the app writes into yours.

CI runs a secret scan, the server and screen tests, the typecheck, the build, the screen flows and
the end-to-end job on every pull request and on `main`. The Rattle compiler is not in git, so results
there come from the TypeScript backup rules.

## Rattle core

`npm run core:build` makes a quick, unproved binary. `npm run core:prove` builds it through Rattle's
proof rules, checks it against the TypeScript mirror and installs it. See [rattle.md](rattle.md).

## Rules and decisions

[CODING_STANDARDS.md](../CODING_STANDARDS.md) has the coding rules, [DESIGN.md](DESIGN.md) the rules
of the screen, and [adr/](adr/) the decisions. A change updates every document it makes wrong.
