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
classification 1,054 lines across 6 files. B30 file I/O and snapshots were measured 2026-12-20
after PR #80 (base main `6fcd4ce`): `engine-writes.ts` 184 -> 293, `engine-permissions.ts`
153 -> 177, `engine-request.ts` 215 -> 211, `engine-tool-update.ts` 87 -> 89, `engine-types.ts`
218 -> 209, `engine-context.ts` 176 -> 178, `engine.ts` 301 -> 272, `util.ts` 213 -> 215,
`store.ts` 267 -> 271, `store-snapshots.ts` 81 -> 91, `file-race.test.ts` 121 -> 316 (+5 tests),
`engine.test.ts` 1,409 -> 1,479 (+3 tests), unit tests 233 -> 241 (31 files unchanged), server
7,324 -> 7,435 lines (51 files), engine split 2,591 -> 2,686 lines (2,414 module lines).
B31 phone composer was measured 2026-12-20 after PR #82 (base main `898af1a`):
`Composer.tsx` 291 -> 297, `web/scripts/e2e.mjs` 737 -> 842 (+5 e2e checks, 43 -> 48), web
`src/` 10,904 -> 10,910 lines, unit tests 241 (31 files unchanged), server lines unchanged;
measured 390×844 model `67..235`/Stop `201..269` (33.9 px overlap) before, `81..181`/`189..265`
with Steer `273..361` (0 overlap, 44 px tall) after. B32 modal focus was measured 2026-12-20
after PR #84 (base main `8f41c23`): new `web/src/lib/modal-focus.ts` 164 lines,
`dialog.tsx` 132 -> 157, `FocusSheet.tsx` 119 -> 143, `web/scripts/e2e.mjs` 842 -> 1175
(+6 e2e checks, 48 -> 54), web `src/` 10,910 -> 11,123 lines, unit tests 241 (31 files
unchanged), server lines unchanged; measured 390×844 dialog close 16×16 -> 36×36,
Settings/Palette/drawer focus escaped -> contained, sheet scroll range 0 -> Proof 278/Files 1260,
Proof bottom y=958..998 -> visible y=680..720. B33 secrets/data modes were measured 2026-12-20
after PR #86 (base main `aa59ccb`): `util.ts` 215 -> 256, `store.ts` 271 -> 276,
`store-events.ts` 437 -> 444, `store-snapshots.ts` 91 -> 100, `engine-connection.ts` 137 -> 140,
server 7,435 -> 7,500 lines (51 files), new `private-data.test.ts` 115 lines (+4 tests), unit
tests 241 -> 245 (31 -> 32 files), web/e2e unchanged; measured `.config/gh/hosts.yml` secret
false -> true, `.config/gh` root false -> true, preview diff leak -> null/no `onBefore`, ACP
read/write allowed -> blocked/no snapshot, data dir 755 -> 700 (existing 0755 tightened to 700),
state/session log/compacted log/snapshot/fx log 644 -> 600. B34 dropped logs/lesson bound were
measured 2026-12-20 after PR #88 (base main `e3cfe23`): `store-events.ts` 444 -> 476,
`store.ts` 276 -> 282, `engine-events.ts` 105 -> 133, `fleet.ts` 83 -> 172,
`engine-state.ts` 20 -> 21, `server.ts` 270 -> 271, new `event-log-health.test.ts` 99 lines and
`lesson-helper.test.ts` 99 lines (+4 tests), unit tests 245 -> 249 (32 -> 34 files), server
7,500 -> 7,657 lines (51 files), engine split 2,689 -> 2,718 total (2,446 module), web/e2e
unchanged; measured one live warning notice plus `/api/health` and `/api/state` `logs.incomplete`
true with `droppedEvents: 2` clearing on next success, persisted recovery notice, default
stubborn helper 15,120 ms with child dead, noisy helper over cap child dead. B35 real-UI e2e
coverage was measured 2026-12-20 after PR #90 (merge `527914a4b1ef7d765bbe2130dc5c560adf053af3`, base main `85b05a0`): `web/scripts/e2e.mjs`
1,175 -> 1,315 lines, e2e 54 -> 57, no product code change; server/web line counts unchanged.
B36 setup page and docs were measured 2026-12-20 after PR #92 (merge `d1a3f1962045cdbc9f01b6cc1d55226344fab428`, base main `1bd5138`):
`static-serving.ts` 106 -> 117, new `docs-claims.test.ts` 51 lines (+2 tests), unit tests
249 -> 251 (34 -> 35 files), server 7,657 -> 7,668 lines (51 files); nonexistent `FLEET_IDE_WEB`
`GET /` 403 -> 200 setup HTML with "web screen is not built yet", markdown links 39 files/40
local links/0 broken. B04b Settings copy was measured 2026-12-20 after PR #94 (merge
`4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`, base main `580163f`): `SettingsDialog.tsx` 297 lines
(copy only), `docs-claims.test.ts` 51 -> 71 lines (same 251 tests; added theme, permission and
ADR assertions), `web/scripts/e2e.mjs` 1,315 -> 1,341 lines (+2 e2e checks, 57 -> 59), unit
tests 251 (35 files unchanged), server/web `src/` line counts unchanged; theme labels Paper/Night
-> Day Press/Night Press and Settings/README permission copy aligned; revert proofs fail e2e
and docs-claims. B06 vault memory path was measured 2026-12-20 after PR #96 (merge
`43a7374887028cae27feb222765c462dab1ca9ec`, base main `62014a2`): `method.ts` 80 -> 211,
`store.ts` 282 -> 296, `store-schema.ts` 34 -> 37, `server.ts` 271 -> 279,
`engine-connection.ts` 140 -> 143, `engine-context.ts` 178 (same), `engine-fx.ts` 91 -> 94,
`engine-state.ts` 21 -> 22, `SettingsDialog.tsx` 297 -> 352, `App.tsx` 300 -> 307, `AppScreen.tsx`
269 -> 272, `docs-claims.test.ts` 71 -> 99, `e2e.mjs` 1,341 -> 1,350 (+1 check, 59 -> 60), unit
tests 251 -> 258 (35 files unchanged), server 7,668 -> 7,832 lines (51 files), web `src/`
11,123 -> 11,198 lines; setting `vaultPath` + env `FLEET_IDE_VAULT` + default `~/Work/vault`,
absent-file placeholders removed, project-note copy removed, invalid configured paths fail
visibly; 10 revert proofs failed as expected. B07 real fx guidance and smoke was measured 2026-12-20 after PR #98 (merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`, base main `b51dc54`): new `scripts/smoke-real-fx.mjs` 199 lines, `server/test/fx-guidance.test.ts` 42 lines, `server/test/fx-smoke.test.ts` 41 lines, `docs-claims.test.ts` 99 -> 123, `engine-guards.test.ts` 151 -> 164, `web/scripts/e2e.mjs` 1,350 -> 1,363 (+1 e2e check, 60 -> 61), `StartPlate.tsx` 68 -> 72, `Sidebar.tsx` 217 (same), `README.md` 221 -> 224, `INSTALL.md` 85 -> 95, `AGENTS.md` 90 -> 91, unit tests 258 -> 262 (35 -> 37 files), server 7,832 lines (51 files, unchanged), web `src/` 11,198 -> 11,202; no login probe, honest binary/login copy, warning unchanged, optional real-fx smoke passed locally (fx 0.0.21, 2026-12-20, exit 0), 6 revert proofs failed as expected. B22 ACP and feature honesty was measured 2026-12-20 after PR #100 (merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`, base main `bb3559a`): new `server/test/acp-honesty.test.ts` 122 lines (+3 tests), `server/test/fixtures/fake-fx.mjs` 873 -> 884, `server/test/docs-claims.test.ts` 123 -> 139, `server/src/engine-notifications.ts` 75 -> 84, `server/src/engine-types.ts` 209 -> 210, `server/src/engine-runtime.ts` 187 -> 188, `web/src/ide/RightRail.tsx` 205 -> 201, `README.md` 224 -> 226, `GLOSSARY.md` 88 -> 86, `AGENTS.md` 91 (same), `web/scripts/e2e.mjs` 1,363 -> 1,375 (+1 e2e check, 61 -> 62), unit tests 262 -> 265 (37 -> 38 files), server 7,832 -> 7,843 lines (51 files), web `src/` 11,202 -> 11,198; right-rail delegate count removed, solo-run copy in README/GLOSSARY/right rail, 3 inbound ACP methods unchanged, unknown `session/update` variants emit one visible warning notice per variant per runtime episode naming the variant; 5 revert proofs failed as expected; e2e 62; render-check free port 35633. Re-measure after changes that affect them; do not estimate.

## Product and checks

| Metric | Value | Source |
| --- | --- | --- |
| Version / tag | 0.3.0 / `v0.3.0` | `package.json`, release |
| node:test suite | 265/265 pass local with proved binaries after B22 (+3 B22 tests; 262/262 after B07; 258/258 after B06; 251/251 after B04b/B36; 249/249 after B34; 245/245 after B33, 241/241 after B30, 233/233 after B29, 227/227 after B28, 226/226 after B27, 222/222 after B26, 218/218 after B25, 215/215 after B21 slice 7, 214 after B21 slice 2, 212 after B18, 211 after B16/B24, 202 after B15, 193 after B14, 188 after B13, 180 after B12, 177 after B11, 176 after B10, 172 after B09, 171 after B08, 169 after B05, 168 at v0.3.0); 263 pass + 2 skipped in CI where no binaries exist | `npm test` |
| CI test run | 263 pass + 2 skipped (265 total, no Rattle binaries) | expected from `gate-core.test.ts:35`, `policy-core.test.ts:43`; B22 branch/PR #100 (265 tests, 38 files, +3 B22 tests; merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`); B07 branch/PR #98 (262 tests, 37 files, +4 B07 tests; merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`); B06 branch/PR #96 (258 tests, 35 files; merge `43a7374887028cae27feb222765c462dab1ca9ec`) |
| Audit wave 2026-12-20 | baseline local: 215/215 tests, typecheck, build, roles, e2e 43 checks, design baseline 2; 12 ready items B25-B36 created; no product code changed | `.factory/AUDIT-2026-12-20.md` |
| B25 state safety 2026-12-20 | `store.ts` 236 -> 267; `store.test.ts` 305 -> 382 (+3 tests); unit tests 215 -> 218; unreadable state load rejects EACCES and leaves bytes/mode; failed save retries after tmp blocker clears | PR #75, `server/test/store.test.ts`, `ITERATION_LOG.md` |
| B26 shutdown safety 2026-12-20 | `acp.ts` 193 -> 210; `engine-fx.ts` 71 -> 91; `main.ts` 40 -> 45; new `daemon-shutdown.test.ts` 314 lines (+4 tests); unit tests 218 -> 222 (29 files); stubborn fx child gone, normal daemon stop ~148 ms, probe SIGKILL ~4007 ms | PR #76, `server/test/daemon-shutdown.test.ts`, `ITERATION_LOG.md` |
| B27 permission settlement 2026-12-20 | `engine-permissions.ts` 61 -> 153; `engine-runtime.ts` 188 -> 187; `engine-lifecycle.ts` 140 -> 145; `engine-operations.ts` 229 -> 235; new `permission-race.test.ts` 218 lines (+4 tests); unit tests 222 -> 226 (30 files); slow-policy close/cancel/exit/reconnect all HTTP 200, no file, one cancelled event, no open waiter; mutation reverts fail all 4 tests | PR #77, `server/test/permission-race.test.ts`, `ITERATION_LOG.md` |
| B28 gate ordering 2026-12-20 | `engine-turn.ts` 75 -> 93; `engine-types.ts` 215 -> 218; `engine-context.ts` 175 -> 176; `engine.ts` 299 -> 301; new `gate-order.test.ts` 130 lines (+1 test); unit tests 226 -> 227 (31 files); slow-gate A + fast B emits and persists gates A then B, proof cards A then B, reduced final gate B `NO_CHANGES`; mutation revert fails with gates B then A | PR #78, `server/test/gate-order.test.ts`, `ITERATION_LOG.md` |
| B31 phone composer 2026-12-20 | `Composer.tsx` 291 -> 297; `web/scripts/e2e.mjs` 737 -> 842 (+5 checks); web `src/` 10,904 -> 10,910; e2e 43 -> 48; 390×844 model `67..235`/Stop `201..269` (33.9 px overlap) -> model `81..181`/Stop `189..265`/Steer `273..361` (0 overlap, 44 px tall); 360 px no overlap | PR #82, `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B32 modal focus/scroll 2026-12-20 | new `modal-focus.ts` 164; `dialog.tsx` 132 -> 157; `FocusSheet.tsx` 119 -> 143; `e2e.mjs` 842 -> 1175 (+6 checks); web `src/` 10,910 -> 11,123; e2e 48 -> 54; 390×844 close 16×16 -> 36×36; Settings/Palette/drawer Tab escape -> contained; sheet scroll range 0 -> Proof 278/Files 1260; Proof bottom y=958..998 -> y=680..720; New run 366×36 fully visible | PR #84, `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B33 secrets/data modes 2026-12-20 | `util.ts` 215 -> 256; `store.ts` 271 -> 276; `store-events.ts` 437 -> 444; `store-snapshots.ts` 91 -> 100; `engine-connection.ts` 137 -> 140; new `private-data.test.ts` 115 lines (+4 tests); unit tests 241 -> 245 (31 -> 32 files); server 7,435 -> 7,500 lines (51 files); `.config/gh/hosts.yml` secret false -> true; `.config/gh` root false -> true; preview leak -> null/no onBefore; ACP read/write allowed -> blocked/no snapshot; data dir 755 -> 700 (existing 0755 tightened); state/log/compaction/snapshot/fx log 644 -> 600; mutation reverts fail 4 secret tests and mode test | PR #86, `server/test/private-data.test.ts`, `ITERATION_LOG.md` |
| B04b Settings copy 2026-12-20 | `SettingsDialog.tsx` 297 lines (copy only); `docs-claims.test.ts` 51 -> 71 lines (same 251 tests); `e2e.mjs` 1,315 -> 1,341 (+2 checks); e2e 57 -> 59; theme labels Paper/Night -> Day Press/Night Press; Settings/README permission copy shared; revert proofs fail e2e `Settings names Day Press and Night Press` and `Settings uses the agreed permission-mode copy`, plus docs-claims for old Settings/ADR copy | PR #94 (merge `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`), `web/src/ide/dialogs/SettingsDialog.tsx`, `README.md`, `docs/adr/0002-flat-night-press-visual-system.md`, `web/scripts/e2e.mjs`, `server/test/docs-claims.test.ts`, `ITERATION_LOG.md` |
| B06 vault memory path 2026-12-20 | `method.ts` 80 -> 211; `store.ts` 282 -> 296; `store-schema.ts` 34 -> 37; `server.ts` 271 -> 279; `engine-connection.ts` 140 -> 143; `engine-fx.ts` 91 -> 94; `engine-state.ts` 21 -> 22; `SettingsDialog.tsx` 297 -> 352; `App.tsx` 300 -> 307; `AppScreen.tsx` 269 -> 272; `docs-claims.test.ts` 71 -> 99; `e2e.mjs` 1,341 -> 1,350; unit tests 251 -> 258 (35 files unchanged); server 7,668 -> 7,832 lines (51 files); web `src/` 11,123 -> 11,198; setting `vaultPath` + env `FLEET_IDE_VAULT` + default `~/Work/vault`; absent files omit sections; project-note copy removed; invalid/unsafe/unreadable configured paths fail visible; 10 revert proofs fail; e2e 60; render-check free port 45913 | PR #96 (merge `43a7374887028cae27feb222765c462dab1ca9ec`), `server/src/method.ts`, `server/src/store.ts`, `server/src/server.ts`, `web/src/ide/dialogs/SettingsDialog.tsx`, `README.md`, `INSTALL.md`, `server/test/method.test.ts`, `server/test/docs-claims.test.ts`, `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B07 real fx guidance and smoke 2026-12-20 | new `scripts/smoke-real-fx.mjs` 199 lines, `fx-guidance.test.ts` 42, `fx-smoke.test.ts` 41; `docs-claims.test.ts` 99 -> 123; `engine-guards.test.ts` 151 -> 164; `e2e.mjs` 1,350 -> 1,363 (+1 check); `StartPlate.tsx` 68 -> 72; `Sidebar.tsx` 217; `README.md` 221 -> 224; `INSTALL.md` 85 -> 95; `AGENTS.md` 90 -> 91; unit tests 258 -> 262 (35 -> 37 files); server 7,832 lines (51 files, unchanged); web `src/` 11,198 -> 11,202; no login probe; honest binary/login copy; warning unchanged; optional local real-fx smoke passed with fx 0.0.21 on 2026-12-20 (exit 0); 6 revert proofs fail; e2e 61; render-check free port 56887 | PR #98 (merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`), `scripts/smoke-real-fx.mjs`, `web/src/ide/StartPlate.tsx`, `web/src/ide/Sidebar.tsx`, `README.md`, `INSTALL.md`, `AGENTS.md`, `package.json`, `server/test/fx-guidance.test.ts`, `server/test/fx-smoke.test.ts`, `server/test/docs-claims.test.ts`, `server/test/engine-guards.test.ts`, `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B22 ACP and feature honesty 2026-12-20 | new `acp-honesty.test.ts` 122 lines (+3 tests); `docs-claims.test.ts` 123 -> 139; `fake-fx.mjs` 873 -> 884; `engine-notifications.ts` 75 -> 84; `engine-types.ts` 209 -> 210; `engine-runtime.ts` 187 -> 188; `RightRail.tsx` 205 -> 201; `README.md` 224 -> 226; `GLOSSARY.md` 88 -> 86; `AGENTS.md` 91; `e2e.mjs` 1,363 -> 1,375 (+1 check); unit tests 262 -> 265 (37 -> 38 files); server 7,832 -> 7,843 lines (51 files); web `src/` 11,202 -> 11,198; right-rail delegate count removed; solo-run copy; 3 inbound ACP methods unchanged; unknown `session/update` variants one warning notice per variant per runtime episode; 5 revert proofs fail; e2e 62; render-check free port 35633 | PR #100 (merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`), `server/src/engine-notifications.ts`, `server/src/engine-types.ts`, `server/src/engine-runtime.ts`, `web/src/ide/RightRail.tsx`, `README.md`, `GLOSSARY.md`, `AGENTS.md`, `server/test/acp-honesty.test.ts`, `server/test/docs-claims.test.ts`, `server/test/fixtures/fake-fx.mjs`, `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B36 setup page/docs 2026-12-20 | `static-serving.ts` 106 -> 117; new `server.test.ts` missing FLEET_IDE_WEB test and `docs-claims.test.ts` 51 lines (+2 tests); unit tests 249 -> 251 (34 -> 35 files); server 7,657 -> 7,668 lines (51 files); nonexistent `FLEET_IDE_WEB` `GET /` 403 -> 200 setup HTML with "web screen is not built yet"; links 39 files/40 local links/0 broken; revert proofs fail `403 !== 200` and docs CI claim | PR #92 (merge `d1a3f1962045cdbc9f01b6cc1d55226344fab428`), `server/src/static-serving.ts`, `server/test/server.test.ts`, `server/test/docs-claims.test.ts`, `ITERATION_LOG.md` |
| B35 real-UI picker/Stop/steer 2026-12-20 | `web/scripts/e2e.mjs` 1,175 -> 1,315 (+3 checks); e2e 54 -> 57; no product change; new checks pass real picker and composer clicks; scratch breaks fail `picked workspace is stored with its real path`, `Stop requests a cancel`, and `server records turn.steered with the composer text while the turn runs` | PR #90 (merge `527914a4b1ef7d765bbe2130dc5c560adf053af3`), `web/scripts/e2e.mjs`, `ITERATION_LOG.md` |
| B34 dropped logs/lesson bound 2026-12-20 | `store-events.ts` 444 -> 476; `store.ts` 276 -> 282; `engine-events.ts` 105 -> 133; `fleet.ts` 83 -> 172; `engine-state.ts` 20 -> 21; `server.ts` 270 -> 271; new `event-log-health.test.ts` 99 lines and `lesson-helper.test.ts` 99 lines (+4 tests); unit tests 245 -> 249 (32 -> 34 files); server 7,500 -> 7,657 lines (51 files); engine split 2,689 -> 2,718; blocked append -> one live warning + `logs.incomplete: true`/`droppedEvents: 2`, disk missing dropped events, next success clears and persists recovery notice; default stubborn helper timed out 15,120 ms child dead; noisy helper over cap child dead; mutation reverts fail event test 1/1, timeout test 1/3, noisy test 1/3, SIGKILL downgrade 2/3 | PR #88, `server/test/event-log-health.test.ts`, `server/test/lesson-helper.test.ts`, `ITERATION_LOG.md` |
| B30 file I/O and snapshots 2026-12-20 | `engine-writes.ts` 184 -> 293; `engine-permissions.ts` 153 -> 177; `engine-request.ts` 215 -> 211; `engine-tool-update.ts` 87 -> 89; `engine-types.ts` 218 -> 209; `engine-context.ts` 176 -> 178; `engine.ts` 301 -> 272; `util.ts` 213 -> 215; `store.ts` 267 -> 271; `store-snapshots.ts` 81 -> 91; `file-race.test.ts` 121 -> 316 (+5 tests); `engine.test.ts` 1,409 -> 1,479 (+3 tests); unit tests 233 -> 241 (31 files); server 7,435 lines (51 files); engine split 2,686 total/2,414 module; FIFO/atomic/execution-snapshot tests pass; 5 mutation reverts fail each new test | PR #80, `server/test/file-race.test.ts`, `server/test/engine.test.ts`, `ITERATION_LOG.md` |
| B29 proof honesty 2026-12-20 | `gate.ts` 187 -> 214; `tools.ts` 221 -> 239; `engine-tool-update.ts` 85 -> 87; `engine-request.ts` 213 -> 215; `shell-verdict.ts` 250 -> 247; `shell-verifiers.ts` 279 -> 338; +6 tests (31 files); malicious kind adds no check line and stays NEEDS_CHECK; plain redirect + 3 pipeline/`||` probes mutate with no verify; write inline commands not checks; normal receipts/known verifiers unchanged; mutation reverts fail each new test | PR #79, `server/test/tools.test.ts`, `server/test/gate.test.ts`, `server/test/tool-honesty.test.ts`, `ITERATION_LOG.md` |
| Browser e2e | 62 checks after B22 (+1 rendered right-rail solo-copy/no-delegate check); 61 after B07 (+1 rendered start-page fx responsibility and healthy-no-warning check); 60 after B06 (+1 Settings vault path control/default check); 59 after B04b (+2 Settings theme/permission-copy/persistence checks); 57 after B35 (+3 real-UI folder-picker/steer/Stop checks); 54 after B32 (+6 modal focus/inert/close-box/sheet-scroll/snap/New-run checks); 48 after B31 (+5 phone composer overlap/44 px checks at 390 light/dark running+pending and 360); 43 after B16 (Load earlier history / live tail); 41 after B05 (plain proof snippets); 40 after B04 (real Settings host:port); 39 after B01; 3 consecutive green local runs after B16 | `npm run e2e`, `web/scripts/e2e.mjs` |
| Render-check | PASSED (demo + `/compact` seeded run on free port 35633 after B22, 56887 after B07, 45913 after B06, 34161 after B04b, 32817 after B36, 44137 after B34, 4 renders + 2 reduced-motion runs; lowest contrast 5.08/5.24/5.41/5.81; S1-S7 0; first-fold Q1-Q5 in view at 1440 and 390; inert controls 13/13 at 1440 and 9/9 at 390 after B07; A1 16/16 at 1440; port 44135 after B33, 34785 after B32, 34605 after B31, 35329 after B30, 43769 after B29) | `web/scripts/render-check.mjs` |
| Design check (dev-only) | 2 findings baseline after B23, both `overused-font` warnings on Geist (`web/src/index.css:9`) and Geist Mono (`:12`); Impeccable 4.13.16, 63 rules, not a CI gate | `npm run design:check` |
| Policy label check | 2/2 checks at 390 light/dark: `Policy: Rattle core · cfdb2eed`, 159x16, one 24px meta row, no truncation/overflow | `npm run design:label-check` |
| Direct primitive base | `@base-ui/react` 1.9.0 only after B24; 3 direct Radix packages removed (remaining `@radix-ui/*` in lock are transitive via `@assistant-ui/react` -> `radix-ui`, `cmdk`, `vaul`) | `web/package.json`, `web/package-lock.json` |
| Dependency audit | 0 vulnerabilities (`web/`) | `npm --prefix web audit` |
| CI wall time on main | ~4m28s total after B07 (verify 42s; browser job 4m22s) | PR #98 run 50679408837; PR #96 run 50675269672 (~4m39s); PR #94 run 50670492896 (~4m37s) |
| Docs links | 0 broken across 39 tracked markdown files/40 local links after B36 (0 broken across 40 markdown files/40 local links + 1 anchor after B19; README/B02 link count kept); test runner scan 39 files/40 links, 0 broken | link check |
| README screenshots | 4 real app captures in `docs/images/` (1440×900 + 390×844, Day Press/Night Press) plus `social-preview.png` | B02 |
| Open issues / stars / forks | 0 / 0 / 0 | `gh api repos/cayleb-james2008/stolos` |
| GitHub hygiene | PR template expanded, issue forms (`bug_report.yml`, `feature_request.yml`) + `config.yml` with blank issues and security/contributing links after B20; `has_wiki: false`; custom social preview not applied (`usesCustomOpenGraphImage: false`, owner upload step) | `.github/`, `gh api`, GraphQL repository query, B20 |

## Code size (lines unless noted)

| Area | Value |
| --- | --- |
| Server | 51 TypeScript files, 7,843 lines (7,832 after B07/B06; 7,668 after B36; 7,657 after B34; 7,500 after B33; 7,435 after B30; 7,324 after B29; 7,219 after B28; 7,195 after B27; 7,093 after B26; 7,049 after B25) |
| Largest server files | `store-events.ts` 476, `shell-verifiers.ts` 338, `store.ts` 296, `engine-writes.ts` 293, `run-search.ts` 292, `server.ts` 279, `engine.ts` 272, `util.ts` 256, `shell-verdict.ts` 247, `shell-parse.ts` 240, `tools.ts` 239, `engine-operations.ts` 235, `gate.ts` 214, `method.ts` 211, `engine-request.ts` 211, `engine-types.ts` 209 |
| Engine split | `engine.ts` 272 + 17 `engine-*.ts` modules (2,446 lines; 2,718 total after B34; 2,689 total after B33; 2,417 module lines after B33) |
| Engine context types | `engine-types.ts` 209 lines after B30 (218 after B29): `EngineContext`, `EngineHost`, `EngineEmit`, 12 `*Ctx` `Pick` aliases across 11 engine modules, `EngineStateCtx`; `engine-context.ts` 176 (`EngineHost` moved out); 12 local declarations deleted (B21 slice 5) |
| Web layering | B21 slice 6 moved `web/src/ide/Marks.tsx` -> `web/src/components/Marks.tsx` (76 lines, byte-identical; exports `CrownMark`, `VerdictStamp`), 9 consumers updated, `Marks` registered in `web/scripts/role-coverage.mjs`; `ide/` <-> `components/fleet/` edges 7 -> 4 (3 `ide/` -> `components/fleet/`, 1 lazy `TurnProof.tsx:5` -> `ide/ProofDetail.tsx`; two follow-up options in BACKLOG B21) |
| Web App props | B21 slice 7: `AppScreenProps` 53 -> 51 (`themeMode`, `theme`, `setThemeMode` replaced by `appTheme: AppTheme` from the `useAppTheme` bundle); `App.tsx` 302 -> 300, `AppScreen.tsx` 272 -> 269; all 10 leaf prop sets unchanged (`AppDialogs` 29, `Sidebar` 13, `TopBar` 12, `ChatHeader` 5, `RightRail` 4, `StartPlate` 3, `Transcript` 7, `PermissionCard` 4, `Composer` 14); 0 constant props; no store or context |
| Server route split | `server.ts` 279 lines (271 after B34; +8 for `POST /api/settings` after B06; 270 after B21 slice 1; +1 logs status in `/api/health` after B34) + `routes/projects.ts` 80 lines (three project read routes); remaining API routes inline |
| Tool-input parsing | `shared/tool-input.ts` 19 lines (common string key lookup + array join); policy wrappers in `server/src/diff.ts` 207 and `web/src/lib/tools.ts` 68 keep their differences (B21 slice 2) |
| Search snippets | `shared/search-text.ts` 13 lines (whitespace flatten + 48/150 lowercase snippet window); policy wrappers in `server/src/run-search.ts` 292 and `web/src/lib/search.ts` 36 keep their differences (B21 slice 3) |
| Tool/shell placement | Reviewed in B21 slice 4 and closed as Option 1 by orchestrator: 0 files moved (`web/src/lib/tools.ts` 68, server `shell*.ts` ~995 and `shell/fleet_ide_window.py` 128 stay); `tools.ts` mid-file `shell.ts` import and 3-line barrel unchanged |
| Web | 11,198 lines after B22 (11,202 after B07; 11,198 after B06; 11,123 after B32; 10,910 after B31; 10,909 at base `e311ed6`); `RightRail.tsx` 201, `StartPlate.tsx` 72, `Sidebar.tsx` 217, `AppScreen.tsx` 272, `App.tsx` 307, `SettingsDialog.tsx` 352, `tokens.css` 540, `modal-focus.ts` 164 |
| Shell classification in TS | 1,054 lines across 6 `shell*.ts` files (not yet in Rattle) |
| Rattle kernels | gate `core/rattle/src/main.rt` 178 lines; policy `core/rattle/policy/policy.rt` 236 lines |
| Tests | 38 `server/test/*.test.ts` files, 265 tests after B22 (+3 B22 tests; 262 after B07; 258 after B06; 251 after B04b/B36; 249 after B34; 245 after B33; 241 after B30; 233 after B29; 227 after B28; 226 after B27; 222 after B26; 218 after B25; 215 after B21 slice 3) |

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
