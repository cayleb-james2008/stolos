# Metrics

Measured at main `76e5e16` (v0.3.0) during the 2026-12-20 audit unless noted; server code sizes
re-measured 2026-12-20 after B21 slice 5 (slice 4 moved no source files), web layering after
B21 slice 6, and web App props after B21 slice 7 (server sizes unchanged in slices 6-7).
Diagnostic audit wave 2026-12-20 (`AUDIT-2026-12-20.md`) changed no product code; stale store/token
line counts were corrected. B25 store safety was measured 2026-12-20 after PR #75 (base main
`4470274`): `store.ts` 236 -> 267, tests 215 -> 218, server 7,018 -> 7,049 lines. B26 shutdown
safety was measured 2026-12-20 after PR #76 (base main `b1c7ad9`): `acp.ts` 193 -> 210,
`engine-fx.ts` 71 -> 91, `main.ts` 40 -> 45, tests 218 -> 222 (29 files), server 7,049 -> 7,093
lines. B27 permission settlement was measured 2026-12-20 after PR #77 (base main `425b10e`):
`engine-permissions.ts` 61 -> 153, `engine-runtime.ts` 188 -> 187, `engine-lifecycle.ts`
140 -> 145, `engine-operations.ts` 229 -> 235, new `permission-race.test.ts` 218 lines (+4 tests),
unit tests 222 -> 226 (29 -> 30 files), server 7,093 -> 7,195 lines (51 files), engine split
2,461 -> 2,563 lines. B28 gate ordering was measured 2026-12-20 after PR #78 (base main
`51096b7`): `engine-turn.ts` 75 -> 93, `engine-types.ts` 215 -> 218, `engine-context.ts`
175 -> 176, `engine.ts` 299 -> 301, new `gate-order.test.ts` 130 lines (+1 test), unit tests
226 -> 227 (30 -> 31 files), server 7,195 -> 7,219 lines (51 files), engine split 2,563 -> 2,587
lines. B29 proof honesty was measured 2026-12-20 after PR #79 (base main `b00de6a`):
`gate.ts` 187 -> 214, `tools.ts` 221 -> 239, `engine-tool-update.ts` 85 -> 87,
`engine-request.ts` 213 -> 215, `shell-verdict.ts` 250 -> 247, `shell-verifiers.ts` 279 -> 338,
`tools.test.ts` 461 -> 540 (+3 tests), `gate.test.ts` 95 -> 128 (+2 tests),
`tool-honesty.test.ts` 250 -> 268 (+1 test), unit tests 227 -> 233 (31 files unchanged), server
7,219 -> 7,324 lines (51 files), engine split 2,587 -> 2,591 lines (2,290 module lines), shell
classification 1,054 lines across 6 files. Re-measure after changes that affect them; do not
estimate.

## Product and checks

| Metric | Value | Source |
| --- | --- | --- |
| Version / tag | 0.3.0 / `v0.3.0` | `package.json`, release |
| node:test suite | 233/233 pass local with proved binaries after B29 (+6 B29 tests; was 227/227 after B28, 226/226 after B27, 222/222 after B26, 218/218 after B25, 215/215 after B21 slice 7, 214 after B21 slice 2, 212 after B18, 211 after B16/B24, 202 after B15, 193 after B14, 188 after B13, 180 after B12, 177 after B11, 176 after B10, 172 after B09, 171 after B08, 169 after B05, 168 at v0.3.0); 231 pass + 2 skipped in CI where no binaries exist | `npm test` |
| CI test run | 231 pass + 2 skipped (233 total, no Rattle binaries) | expected from `gate-core.test.ts:35`, `policy-core.test.ts:43`; CI on PR #79 (233 tests, 31 test files, +6 B29 tests vs PR #78); docs-only audit PR #74 adds no code tests |
| Audit wave 2026-12-20 | baseline local: 215/215 tests, typecheck, build, roles, e2e 43 checks, design baseline 2; 12 ready items B25-B36 created; no product code changed | `.factory/AUDIT-2026-12-20.md` |
| B25 state safety 2026-12-20 | `store.ts` 236 -> 267; `store.test.ts` 305 -> 382 (+3 tests); unit tests 215 -> 218; unreadable state load rejects EACCES and leaves bytes/mode; failed save retries after tmp blocker clears | PR #75, `server/test/store.test.ts`, `ITERATION_LOG.md` |
| B26 shutdown safety 2026-12-20 | `acp.ts` 193 -> 210; `engine-fx.ts` 71 -> 91; `main.ts` 40 -> 45; new `daemon-shutdown.test.ts` 314 lines (+4 tests); unit tests 218 -> 222 (29 files); stubborn fx child gone, normal daemon stop ~148 ms, probe SIGKILL ~4007 ms | PR #76, `server/test/daemon-shutdown.test.ts`, `ITERATION_LOG.md` |
| B27 permission settlement 2026-12-20 | `engine-permissions.ts` 61 -> 153; `engine-runtime.ts` 188 -> 187; `engine-lifecycle.ts` 140 -> 145; `engine-operations.ts` 229 -> 235; new `permission-race.test.ts` 218 lines (+4 tests); unit tests 222 -> 226 (30 files); slow-policy close/cancel/exit/reconnect all HTTP 200, no file, one cancelled event, no open waiter; mutation reverts fail all 4 tests | PR #77, `server/test/permission-race.test.ts`, `ITERATION_LOG.md` |
| B28 gate ordering 2026-12-20 | `engine-turn.ts` 75 -> 93; `engine-types.ts` 215 -> 218; `engine-context.ts` 175 -> 176; `engine.ts` 299 -> 301; new `gate-order.test.ts` 130 lines (+1 test); unit tests 226 -> 227 (31 files); slow-gate A + fast B emits and persists gates A then B, proof cards A then B, reduced final gate B `NO_CHANGES`; mutation revert fails with gates B then A | PR #78, `server/test/gate-order.test.ts`, `ITERATION_LOG.md` |
| B29 proof honesty 2026-12-20 | `gate.ts` 187 -> 214; `tools.ts` 221 -> 239; `engine-tool-update.ts` 85 -> 87; `engine-request.ts` 213 -> 215; `shell-verdict.ts` 250 -> 247; `shell-verifiers.ts` 279 -> 338; +6 tests (31 files); malicious kind adds no check line and stays NEEDS_CHECK; plain redirect + 3 pipeline/`||` probes mutate with no verify; write inline commands not checks; normal receipts/known verifiers unchanged; mutation reverts fail each new test | PR #79, `server/test/tools.test.ts`, `server/test/gate.test.ts`, `server/test/tool-honesty.test.ts`, `ITERATION_LOG.md` |
| Browser e2e | 43 checks after B16 (Load earlier history / live tail); 41 after B05 (plain proof snippets); 40 after B04 (real Settings host:port); 39 after B01; 3 consecutive green local runs after B16 | `npm run e2e`, `web/scripts/e2e.mjs` |
| Render-check | PASSED (demo + `/compact` seeded run on free port 43769 after B29, 4 renders + 2 reduced-motion runs; lowest contrast 5.08/5.24/5.41/5.81; S1-S7 0; A1 16/16 at 1440 and 9/9 at 390) | `web/scripts/render-check.mjs` |
| Design check (dev-only) | 2 findings baseline after B23, both `overused-font` warnings on Geist (`web/src/index.css:9`) and Geist Mono (`:12`); Impeccable 4.13.16, 63 rules, not a CI gate | `npm run design:check` |
| Policy label check | 2/2 checks at 390 light/dark: `Policy: Rattle core · cfdb2eed`, 159x16, one 24px meta row, no truncation/overflow | `npm run design:label-check` |
| Direct primitive base | `@base-ui/react` 1.9.0 only after B24; 3 direct Radix packages removed (remaining `@radix-ui/*` in lock are transitive via `@assistant-ui/react` -> `radix-ui`, `cmdk`, `vaul`) | `web/package.json`, `web/package-lock.json` |
| Dependency audit | 0 vulnerabilities (`web/`) | `npm --prefix web audit` |
| CI wall time on main | ~4m05s total (verify ~29s; browser job ~4m05s: Chromium install ~20s, e2e ~1m23s, render-check ~1m58s) | GitHub Actions run 50562296523 |
| Docs links | 0 broken across 40 markdown files/40 local links + 1 anchor after B19 (README/B02 link count kept); test runner scan 39 files/37 links, 0 broken | link check |
| README screenshots | 4 real app captures in `docs/images/` (1440×900 + 390×844, Day Press/Night Press) plus `social-preview.png` | B02 |
| Open issues / stars / forks | 0 / 0 / 0 | `gh api repos/cayleb-james2008/stolos` |
| GitHub hygiene | PR template expanded, issue forms (`bug_report.yml`, `feature_request.yml`) + `config.yml` with blank issues and security/contributing links after B20; `has_wiki: false`; custom social preview not applied (`usesCustomOpenGraphImage: false`, owner upload step) | `.github/`, `gh api`, GraphQL repository query, B20 |

## Code size (lines unless noted)

| Area | Value |
| --- | --- |
| Server | 51 TypeScript files, 7,324 lines (after B29; 7,219 after B28; 7,195 after B27; 7,093 after B26; 7,049 after B25; 7,018 after B21 slice 5; 7,042 after slice 3) |
| Largest server files | `store-events.ts` 437, `shell-verifiers.ts` 338, `engine.ts` 301, `run-search.ts` 292, `server.ts` 270, `store.ts` 267, `shell-verdict.ts` 247, `shell-parse.ts` 240, `tools.ts` 239, `engine-operations.ts` 235, `engine-types.ts` 218, `engine-request.ts` 215, `gate.ts` 214 |
| Engine split | `engine.ts` 301 + 17 `engine-*.ts` modules (2,290 lines; 2,591 total after B29) |
| Engine context types | `engine-types.ts` 218 lines: `EngineContext`, `EngineHost`, `EngineEmit`, 12 `*Ctx` `Pick` aliases across 11 engine modules, `EngineStateCtx`; `engine-context.ts` 176 (`EngineHost` moved out); 12 local declarations deleted (B21 slice 5) |
| Web layering | B21 slice 6 moved `web/src/ide/Marks.tsx` -> `web/src/components/Marks.tsx` (76 lines, byte-identical; exports `CrownMark`, `VerdictStamp`), 9 consumers updated, `Marks` registered in `web/scripts/role-coverage.mjs`; `ide/` <-> `components/fleet/` edges 7 -> 4 (3 `ide/` -> `components/fleet/`, 1 lazy `TurnProof.tsx:5` -> `ide/ProofDetail.tsx`; two follow-up options in BACKLOG B21) |
| Web App props | B21 slice 7: `AppScreenProps` 53 -> 51 (`themeMode`, `theme`, `setThemeMode` replaced by `appTheme: AppTheme` from the `useAppTheme` bundle); `App.tsx` 302 -> 300, `AppScreen.tsx` 272 -> 269; all 10 leaf prop sets unchanged (`AppDialogs` 29, `Sidebar` 13, `TopBar` 12, `ChatHeader` 5, `RightRail` 4, `StartPlate` 3, `Transcript` 7, `PermissionCard` 4, `Composer` 14); 0 constant props; no store or context |
| Server route split | `server.ts` 270 lines + `routes/projects.ts` 80 lines after B21 slice 1 (three project read routes); remaining API routes inline |
| Tool-input parsing | `shared/tool-input.ts` 19 lines (common string key lookup + array join); policy wrappers in `server/src/diff.ts` 207 and `web/src/lib/tools.ts` 68 keep their differences (B21 slice 2) |
| Search snippets | `shared/search-text.ts` 13 lines (whitespace flatten + 48/150 lowercase snippet window); policy wrappers in `server/src/run-search.ts` 292 and `web/src/lib/search.ts` 36 keep their differences (B21 slice 3) |
| Tool/shell placement | Reviewed in B21 slice 4 and closed as Option 1 by orchestrator: 0 files moved (`web/src/lib/tools.ts` 68, server `shell*.ts` ~995 and `shell/fleet_ide_window.py` 128 stay); `tools.ts` mid-file `shell.ts` import and 3-line barrel unchanged |
| Web | 10,904 lines (10,909 at base `e311ed6`); `AppScreen.tsx` 269, `App.tsx` 300, `SettingsDialog.tsx` 297, `tokens.css` 540 |
| Shell classification in TS | 1,054 lines across 6 `shell*.ts` files (not yet in Rattle) |
| Rattle kernels | gate `core/rattle/src/main.rt` 178 lines; policy `core/rattle/policy/policy.rt` 236 lines |
| Tests | 31 `server/test/*.test.ts` files (233 tests after B29; 227 after B28; 226 after B27; 222 after B26; 218 after B25; 215 after B21 slice 3) |

## Audit captures

- 19 screenshots in scratch audit folder (`run-desktop-light/dark`, `run-phone-light/dark`,
  proof, search, settings, files, dialogs, start, permission card; desktop 1440×900, phone
  390×844).
- Front-end audit: no console errors, no failed HTTP requests, no horizontal overflow at captured
  widths, minimum text size 12 px. Phone run header measured 339 px of 844 px at v0.3.0 (top bar
  48 + header 291); B03 compacted it to 135 px at 390 px (320 px: 153 px wrapped; 768 px: 245–269 px
  unchanged tablet; 1440 px: 141 px unchanged).

## Rattle proofs (local, x86-64 Linux)

- Gate: Bazel-proved binary `5d251fdc…`, theorem `87cc3773…`; policy: proved binary `cfdb2eed…`,
  theorem `da08432e…`. Theorem covers MIR proof of the programs plus logic/stdlib/backend chain;
  compiler, AnTT checker and unproved stdlib are trusted; TS parity is tested, not proved.
  Re-run `npm run core:prove` to refresh hashes.
