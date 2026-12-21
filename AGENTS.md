# Stolos (Fleet IDE) — agent notes

Stolos is a local-first agentic IDE: a loopback daemon (`127.0.0.1:4780`) drives the `fx acp`
agent engine over stdio, and a React screen shows one workspace, its runs, approvals and a proof
of every turn. Owner: Cayleb. Repo: `cayleb-james2008/stolos`. Read `README.md`, `GLOSSARY.md`,
`CODING_STANDARDS.md`, `CONTRIBUTING.md`, `web/JOB.md`, `web/ROLE-COVERAGE.md`, `docs/adr/` and
`.factory/` before changing anything. Global owner rules live in `~/.agents/AGENTS.md`.

## Stack contract

- **Rattle (`.rt`) owns pure backend and domain logic where it is supported** — today
  `fleet-gate` (`core/rattle/src/main.rt`) and the `fleet-policy` v1/v2 permission and door-class kernel
  (`core/rattle/policy/policy.rt`). Rattle is a research preview, never production-ready, x86-64
  Linux only, not maintained or security audited. Keep the proved/unproved wording honest, keep
  a TypeScript mirror and parity table, label `source: "rattle"` only when the binary actually
  ran, and never silently swap Rattle out. Plan and waits: `docs/rattle-backend-plan.md`,
  ADR 0009, `core/rattle/README.md`.
- **Front end is TypeScript + React + Vite (strict)**, Tailwind 4, quiet neutral Night Press /
  Day Press workbench (ADR 0011, superseding ADR 0010). Keep the quiet flat look unless the owner asks.
- **Daemon is Node 26 erasable TypeScript** (`.ts` directly, `import type`, explicit `.ts`
  extensions). No database; state stays in `~/.local/share/fleet-ide/`. Loopback Host/Origin
  and JSON content-type guards stay. The owner's assistant and the factory may rebuild and
  restart the live daemon on `:4780` when asked, and it must be brought to current `main` after
  each release and must not be left on an older version; still do not touch the in-app git
  commit/status workflow or delete the old demo run without the owner asking.

## Commands

- `npm --prefix web ci` — install web dependencies (server has none)
- `npm test` — node:test suite (Rattle parity skips honestly when binaries are absent)
- `npm run design:check` / `npm run design:label-check` — dev-only Impeccable baseline report and 390px policy-label check (not CI gates; see `docs/DESIGN.md`)
- `npm run typecheck` — web + server strict TypeScript
- `npm run build` — Vite build to `web/dist`
- `npm run roles` — house library role coverage
- `npm run e2e` — build + isolated fake-fx daemon + Chromium full user path
- `npm run smoke:fx` — optional local real-fx smoke (isolated daemon, temp workspace under `~/Work/scratch`, never run in CI, skips cleanly when `fx` is missing)
- seeded render-check — isolated daemon on a free port + `/compact`, then `node web/scripts/render-check.mjs` with `FLEET_IDE_BASE`; `npm run gate` uses seeded `:4780`
- `npm run core:prove` — build + install the Bazel-proved Rattle gate and policy kernels (needs Rattle source, bootstrapped compiler/AnTT, Bazel 9)
- `npm run core:build` — unproved CLI build of both kernels (labelled unproved)
- `./scripts/update-live.sh` — bring the live daemon to `main`: fast-forward pull, web build, `npm run core:prove` rebuild of the proved gate and policy binaries before restart, health check and binary hashes
- `npm run seed`, `./scripts/install-local.sh`, `npm --prefix web audit` — demo seed, launcher install, dependency audit

## Docs and records

- Product/contract: `README.md`, `INSTALL.md`, `GLOSSARY.md`, `CONTRIBUTING.md`,
  `CODING_STANDARDS.md`, `SECURITY.md`, `CHANGELOG.md`.
- Decisions: `docs/adr/0001`–`0012`; Rattle plan `docs/rattle-backend-plan.md`.
- UI: `web/JOB.md`, `web/ROLE-COVERAGE.md`, `web/STACK.lock.md`, `web/src/tokens.css`,
  `web/src/motion.ts`.
- Factory: `.factory/CONTROL.md` (control and boundaries), `.factory/EXECUTION_STATE.json` (short
  state), `.factory/BACKLOG.md` (open items only) and `.factory/LOG.md` (short log); iteration
  skill at `.agents/skills/project-factory/SKILL.md`.
- Outside plugin: OpenCode Fleet sidebar lives in `cayleb-james2008/fleet` (`opencode-plugin/`,
  tabs **Fleet** `:18430` and **IDE** `:4780`); build there, don't restart desktop apps.

## Key rules

- **Screen:** three-column IDE layout; flat neutral surfaces (Day Press paper / Night Press graphite),
  no glass/blur/shine/glows/grid, monochrome ink primary buttons, one restrained teal accent,
  sentence-case labels; colours from `web/src/tokens.css` (no hardcoded hex), motion from
  `web/src/motion.ts`, text ≥12px, body contrast ≥4.5:1, reduced motion honest; flat `bg-scrim`
  overlays; `web/JOB.md` questions stay in the first fold at 1440x900 and 390x844. Register new
  library roles in `web/ROLE-COVERAGE.md`. For every UI change, critique the changed screen at
  390x844 and 1440x900 in light and dark (hover, press, focus, contrast), keep render-check
  green, and add no new primitive or component library without an owner decision.
- **Server/security:** paths go through `resolveWithin` / `expandHome`; secret files and hidden
  folder rules stay; no credentials in code, fixtures, state, logs or UI; unfinished tool steps
  become `failed` with a truthful reason; receipts/verdicts unchanged by recovery. Workspace file
  reads open non-blocking and reject non-regular files such as FIFOs before reading; writes use a
  same-directory temp file, preserve mode, check the same inode and rename atomically; snapshots
  come from bytes freshly read at execution, not previews, and never exist for denied or no-op
  edits. Never relax a test, guard, contrast token or threshold to make a check pass.
- **Gate/policy:** `server/src/gate.ts` and `server/src/policy.ts` are executable mirrors; a
  change to `.rt` updates the mirror, parity table and docs. `core/build/` binaries are
  git-ignored local artifacts; never commit them or claim an unproved build is proved. Gate
  check must pass after the last edit for `VERIFIED`. Gate evaluation and emission serialize per
  session in turn finish order, so a slow gate cannot overtake a later turn's proof. Escape every
  receipt field to one safe token, validate/sanitize ACP tool kind and name, scan pipeline/`||`
  segments for mutations without counting them as checks, and count only known verifiers (not
  arbitrary scripts or inline interpreter bodies).
- **Rattle additions:** bounded versioned interface, TS mirror + parity table, fallback test,
  honest source label, proved/unproved build path documented, plan/ADR updated; keep policy
  fallbacks fail-closed and secrets off argv.

## Publish

Work on a branch in a worktree under `~/Work/scratch/<task>` (never build in the live checkout
when it can avoid it). Open a PR, get an independent read-only review, run the full checks
(tests, typecheck, build, roles, e2e, seeded render-check) plus any relevant targeted check,
merge when CI is green, then delete the merged branch. Use Conventional Commit titles. Bump the
version in `package.json`, `web/package.json`/lock, `server/src/version.ts` and `CHANGELOG.md`,
then tag and create a GitHub release once the merged tree is green. Never force-push `main` or
rewrite shared history. Keep one version everywhere. Routine dependency bumps (patch/minor
updates and lockfile refreshes) are the factory's job under Cayleb's name; Dependabot stays
enabled only for security alerts and security updates. Do not commit `node_modules`, build
output, logs, caches, scratch, captures, audit dumps, internal experiment notes or secrets. Keep
the README true today and update it with any change that makes it wrong. `~/.agents/AGENTS.md`
is the only global rule file.
