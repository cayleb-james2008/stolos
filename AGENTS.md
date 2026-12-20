# Fleet IDE — local agent notes

Read `README.md`, `web/JOB.md`, `web/ROLE-COVERAGE.md` and `docs/adr/` before changing the app.
Global owner rules live in `~/.agents/AGENTS.md`; this file only adds what is specific here.

## Commands

- `npm test` — server unit tests (node:test, 168 tests, includes Rattle core and policy parity when the proved binaries are built locally; skips honestly when they are not)
- `npm run typecheck` — web and server TypeScript
- `npm run build` — Vite build to `web/dist` (served live by the daemon)
- `npm run e2e` — build + isolated daemon with fake fx + Chromium full user path
- `npm run core:build` — rebuild the unproved CLI `core/build/fleet-gate` and `core/build/fleet-policy` from `core/rattle/src/main.rt` and `core/rattle/policy/policy.rt` with the bundled Rattle compiler
- `npm run core:prove` — build + install the Bazel-proved Rattle gate and policy kernels (needs Rattle upstream source + bootstrapped compiler/AnTT + Bazel 9)
- `npm run seed` — reseed the demo workspace and verified run through the running API
- `npm run roles` — role coverage (house-frontend gate)
- `npm run gate` — render-check; requires the daemon on `:4780` with seeded state
- `./scripts/install-local.sh` — install the launcher and desktop entry

The daemon is the systemd user unit `fleet-ide`. Web-only changes need no restart; server
changes restart it only on request, since it is a live service.

## Screen rules

- Three-column classic IDE shape: left = projects, sessions and menu actions; center = chat;
  right = telemetry (context, proof, method, skills). Phones get a sessions sheet and a left
  rail hidden; no permanent bottom overlays.
- Flat surfaces only: no glass, blur, artificial shine or decorative borders. The owner's Kairos
  direction (ADR 0010, amending ADR 0002) allows a faint token grid and restrained neon glow on
  data indicators, lines, rings and proof stamps, plus uppercase mono labels, compact thin-border
  cards, pill status chips, sparklines and radar/arc motifs. Keep real light and dark themes,
  4.5:1 text contrast, 12px minimum text and reduced motion honest.
- All colour comes from `web/src/tokens.css` (no hardcoded hex in components). `--blue` is the
  Kairos mint/cyan accent; `--signal-pink` is the hot-pink alert/negative signal; status colours
  are data, not decoration.
- Text is at least 12px, contrast at least 4.5:1 for body copy, focus-visible outlines use
  `--blue` on native controls. Use `@/components/ui/...` and the house libraries; register any
  new library usage in `web/ROLE-COVERAGE.md`.
- Overlays use the flat `--scrim` token (`bg-scrim`), never `backdrop-blur` or hardcoded
  white/black overlay colours; `.tone-raised` is flat. Reopening the active run or reconnecting
  keeps its draft and attached images; a gate for a non-active run shows a finish toast with
  **Open run**; the compact FocusSheet drawer (<768px) dismisses on navigation.
- Motion values live in `web/src/motion.ts`; no bounce. Everything respects reduced motion.
- Keep `web/JOB.md` questions visible in the first fold at 1440x900 and 390x844.

## Server rules

- Node 26 runs `.ts` directly with type stripping: erasable TypeScript only, `import type` for
  types, explicit `.ts` extensions in relative imports.
- Loopback only. Mutations require `Content-Type: application/json`, plus loopback Host/Origin
  checks. Never widen the bind address or remove those guards.
- All file paths from callers must go through `resolveWithin` / `expandHome` and stay inside the
  project or allowed root. Folders starting with `.` are hidden in the folder browser.
- State lives in one directory (`~/.local/share/fleet-ide/`). Don't add a database or a second
  store.
- Never put credentials in state, logs, fixtures or UI text. Engine auth belongs to `fx`.
- Unfinished tool steps are honest: a tool still `pending`/`in_progress` when a turn finishes,
  the connection exits or closes, cancel grace detaches, or daemon restart recovery runs becomes
  `failed` with a truthful reason (`server/src/tool-recovery.ts`). Receipts and gate verdicts
  must not change for an unfinished step; never double-fail the synthetic fs write card already
  failed by pending-permission resolution.

## Gate rules

- `server/src/gate.ts` classifies receipts as `VERIFIED`, `NEEDS_CHECK`, `FAILED` or
  `NO_CHANGES`; `server/test/gate.test.ts` is the reference table and `gate-core.test.ts` checks the
  built Rattle core against it.
- Only label a result `source: "rattle"` when `core/build/fleet-gate` or
  `core/build/fleet-policy` actually ran and returned a valid result. If the binary is missing or
  errors, fall back to the TypeScript mirror and say so.
- The gate source is `core/rattle/src/main.rt`; the policy source is
  `core/rattle/policy/policy.rt`. `npm run core:prove` builds both Bazel-proved kernels (theorem
  artifacts `core/build/fleet-gate.theorem` and `core/build/fleet-policy.theorem`, previous
  binaries kept as `.prev`; needs Rattle upstream source + bootstrapped compiler/AnTT + Bazel 9).
  `npm run core:build` rebuilds the unproved CLI core from the bundled compiler in
  `core/rattle-build/` (git-ignored). Do not claim a theorem covers the CLI executable:
  Rattle's self-hosted compiler, AnTT checker implementation and explicitly unproved stdlib
  modules are trusted, and mirror parity is tested.
- A gate check must pass after the last edit for `VERIFIED`. Never edit the comparison to make a
  run pass; fix the work and rerun.

## Rattle backend rules

- The backend direction is Rattle-first for pure decisions: read
  `docs/rattle-backend-plan.md`, ADR 0009 and `core/rattle/README.md` before moving any backend
  behavior into `.rt`. Today `fleet-gate` and the `fleet-policy` v1 permission slice are
  Rattle-owned; the loopback HTTP/SSE daemon, ACP client, engine, store, snapshots and search
  stay the TypeScript adapter until the plan's waits clear. Rattle is a research preview, not
  production ready.
- A new `.rt` module needs a bounded versioned interface, a TypeScript mirror with a parity
  table (`server/test/gate-core.test.ts`, `server/test/policy-core.test.ts`), honest fallback
  labels (`rattle` only when the binary actually ran), a proved or
  explicitly unproved build path, and an updated plan/ADR. Never present an unproved CLI build
  as Bazel-proved.
- The React front end talks only to the loopback daemon; never invoke `.rt` binaries from the
  browser. Keep policy fallbacks fail-closed (deny/ask) and never put secrets on argv or broad
  temp files.

## Fleet sidebar plugin

The OpenCode Fleet panel lives in the Fleet repository (`cayleb-james2008/fleet`, `opencode-plugin/`: `src/gui.tsx`,
`src/contract.ts`; bundle `dist/gui-experimental.cjs`). Its side panel has two tabs: **Fleet**
(`127.0.0.1:18430`, follows the current session) and **IDE** (`127.0.0.1:4780/`). Build with
`npm run build` there; do not restart the desktop app as part of a build.

## Repository standard

This is the default for every change, by every agent, in every repository Cayleb owns. Fleet (https://github.com/cayleb-james2008/fleet) is the reference repository; the full checklist is Fleet's `repository-stewardship` skill and its `references/github-presentation.md`.

- **README is true today.** It describes what the project is now, grounded in the code: `# Name`, one bold plain sentence on what it does and for whom, a `&nbsp;·&nbsp;` link strip, real screenshots if there is a UI, `## Install` near the top (an agent prompt plus one command, backed by `INSTALL.md` when installable), how it works, exact test commands, honest limits, license. Any change that makes the README wrong updates it in the same pull request.
- **Clean root.** README, LICENSE, SECURITY, CONTRIBUTING, CHANGELOG, INSTALL (when installable), manifest and lockfile, source, tests, docs, scripts, config dotfiles. Anything else at the top level needs a reason.
- **Never committed.** `node_modules`, build output, caches, agent scratch, run logs, review and audit dumps, captures, local editor state, `.env*`, home-directory paths, secrets, large media. Run output goes to gitignored folders or release assets. Add the `.gitignore` rule before the first run, not after.
- **Delete, don't park.** Dead code, stale docs, retired experiments and old plans are deleted, not kept "just in case". Git history keeps them.
- **Branches and commits.** Work on a branch, open a pull request, merge it once checks pass, then delete the branch. Small focused commits with Conventional Commit titles (`feat:`, `fix:`, `docs:`, `chore:`). No AI co-author trailers. Delete only fully merged branches. Never force-push `main` or rewrite shared history.
- **CI stays green.** Tests and lint run on every push and pull request, with minimal `permissions`, superseded runs cancelled, and third-party actions pinned.
- **One version** across manifest, `CHANGELOG.md` and the release tag.
- **Nothing private goes public.** No tokens, keys, private names, customer data or machine paths. If a secret was ever committed, report it: a new commit does not remove it from history.
