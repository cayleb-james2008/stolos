# Contributing

Fleet IDE is a local-first agentic IDE: a Node daemon on `127.0.0.1:4780`, a React screen, and an
`fx acp` engine child process. Read `AGENTS.md`, `README.md`, `GLOSSARY.md`,
`CODING_STANDARDS.md` and `docs/adr/` before changing anything — they record the invariants the
checks below enforce.

## Setup

Requirements: Node 26 (the server runs TypeScript directly with type stripping), `curl` (for
`install-local.sh` and the launcher), Python 3 with PyGObject + WebKit2GTK 4.1 only for the
native window, and `fx` on `PATH` logged in, only to run real agent turns. Everything else —
tests, typecheck, build, roles, the fake-fx browser suite — runs without `fx` and without the
Rattle binary.

```sh
npm --prefix web ci     # web dependencies (the server has none)
npm run build           # production screen to web/dist (the daemon serves a setup page without it)
npm test                # server unit tests (node --test)
npm run typecheck       # web + server TypeScript
npm run roles           # house library role coverage
npm run e2e             # isolated daemon + fake fx + Chromium, full user path
npm --prefix web audit  # dependency audit (expected clean)
```

Without a built screen, the daemon serves a setup page at `/` that says the web screen is not
built yet. `npm run e2e` needs a Chromium/Chrome (`CHROME_PATH`, `/usr/bin/chromium`, or a
playwright-core cache under `~/.cache/ms-playwright`). `npm run gate` (render-check) needs a
running seeded daemon on `:4780`; screenshots land in `web/.shots/`.

## Rules that keep the checks honest

- Never relax a test, guard, contrast token or threshold to make a run pass. Fix the work.
- Server code is erasable TypeScript only: no enums, namespaces, parameter properties or
  decorators; `import type` for types; explicit `.ts` extensions on relative imports.
- All caller-supplied paths go through `resolveWithin` / `expandHome` and stay confined;
  mutations keep the JSON content-type and loopback Host, and a present non-loopback Origin is
  rejected. Never widen the bind.
- Colours and motion values come from `web/src/tokens.css` and `web/src/motion.ts`; flat neutral
  surfaces only (no glass, blur, glows, background grid or gradient fills; monochrome ink primary
  buttons and one restrained teal accent, per ADR 0011). Minimum text size 12px; body contrast at
  least 4.5:1.
- New pure server logic gets a `node:test` case in `server/test/`. Behaviour changes that
  future work depends on get an ADR in `docs/adr/`.
- No credentials in code, fixtures, state, logs or UI text — ever. Test fixtures use fake values.
- The Rattle core binary is git-ignored and never committed. Label verdicts `rattle` only when
  the binary actually ran; otherwise the TypeScript mirror is the honest label.

## Reporting issues and pull requests

Report bugs and feature requests through the issue forms. For a security problem, follow
`SECURITY.md`; do not post vulnerability details in a public issue.

A pull request should solve one small problem and fill in the PR template: what changed and why,
a task link, and the checks you ran. Run `npm test`, `npm run typecheck`, `npm run build`,
`npm run roles`, `npm run e2e`, the seeded render-check, and `npm run design:check` (baseline
2 findings). Update docs and `CHANGELOG.md` when behavior changes, replace sanitized screenshots
when the UI changes, and update the short `.factory/` records (state, open backlog, log) in the
same PR for factory work. Say what you could not run and why. One clean, descriptive commit series; no AI co-author trailers needed.
