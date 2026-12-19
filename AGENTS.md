# Fleet IDE — local agent notes

Read `README.md`, `web/JOB.md`, `web/ROLE-COVERAGE.md` and `docs/adr/` before changing the app.
Global owner rules live in `~/.agents/AGENTS.md`; this file only adds what is specific here.

## Commands

- `npm test` — server unit tests (node:test, 155 tests, includes Rattle core parity when the proved core is built locally; skips honestly when it is not)
- `npm run typecheck` — web and server TypeScript
- `npm run build` — Vite build to `web/dist` (served live by the daemon)
- `npm run e2e` — build + isolated daemon with fake fx + Chromium full user path
- `npm run core:build` — rebuild the unproved CLI `core/build/fleet-gate` from `core/rattle/src/main.rt` with the bundled Rattle compiler
- `npm run core:prove` — build + install the Bazel-proved Rattle core (needs Rattle upstream source + bootstrapped compiler/AnTT + Bazel 9)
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
- Flat surfaces only. No glass, blur, glow, artificial shine or decorative borders; the owner's
  words for the visual direction are recorded in `docs/adr/0002-flat-night-press-visual-system.md`.
- All colour comes from `web/src/tokens.css`. One accent (`--blue`, ember) and the ink pair for
  primary buttons; status colours are data, not decoration.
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
- Only label a result `source: "rattle"` when `core/build/fleet-gate` actually ran and returned a
  valid verdict. If the binary is missing or errors, fall back to the TypeScript mirror and say so.
- The core source is `core/rattle/src/main.rt`. `npm run core:prove` builds the Bazel-proved
  Rattle verdict (theorem artifact `core/build/fleet-gate.theorem`, previous binary kept as
  `fleet-gate.prev`; needs Rattle upstream source + bootstrapped compiler/AnTT + Bazel 9).
  `npm run core:build` rebuilds the unproved CLI core from the bundled compiler in
  `core/rattle-build/` (git-ignored). Do not claim a theorem covers the CLI executable:
  Rattle's self-hosted compiler, AnTT checker implementation and explicitly unproved stdlib
  modules are trusted, and mirror parity is tested.
- A gate check must pass after the last edit for `VERIFIED`. Never edit the comparison to make a
  run pass; fix the work and rerun.

## Fleet sidebar plugin

The OpenCode Fleet panel lives in `~/Work/projects/fleet/opencode-plugin` (`src/gui.tsx`,
`src/contract.ts`; bundle `dist/gui-experimental.cjs`). Its side panel has two tabs: **Fleet**
(`127.0.0.1:18430`, follows the current session) and **IDE** (`127.0.0.1:4780/`). Build with
`npm run build` there; do not restart the desktop app as part of a build.
