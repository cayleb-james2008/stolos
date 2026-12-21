# Project state

Last updated: 2026-12-21 (B39 replay-linked proof ledger PR #110 merged as `48195d9e57bdb6419db6d34a4343cbb640d5b630`; feature commit `bcb2765`; base main `8d7b154`; prior B38 proof contract before edit PR #108 merged as `8d7b154fb460fd1d6ad2b1990fa13707416d46c0`; prior B37 PR #106 merged as `fc91016eefe8aaac03c562e961ef199627e8bcee`; v0.4.0 release PR #104 merged as `424467a1516fd15320dd6f2fb2474a0e357d30ac`; annotated tag `v0.4.0` on `424467a`; GitHub release published 2026-12-20; after B21 ProofDetail Option 2 PR #102 merged as `75a7571702fc93198deb2d09c44ba396f6c1d985`; base main `ded244e`; after B22 PR #100 merged as `a0cac50399d4b489fb0c291cd94a03c888f481a3`; base main `bb3559a`; after B07 PR #98 merged as `e11267bbc1d4b563bf6b19de5f1a28658def1526`; base main `b51dc54`; after B06 PR #96 merged as `43a7374887028cae27feb222765c462dab1ca9ec`; base main `62014a2`; after B04b PR #94 merged as `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`; base main `580163f`; after B36 PR #92 merged as `d1a3f1962045cdbc9f01b6cc1d55226344fab428`; base main `1bd5138`; after B35 PR #90 merged as `527914a4b1ef7d765bbe2130dc5c560adf053af3`; base main `85b05a0eef7504cb6a67d75fbcfad90053385256`; after B34 PR #88 merged as `e3936cc31425b42777e511ac669e68ea6abee629`; base main `e3cfe23174bf22e459b0663963f6e79938da8c3c` is the B33 closeout merge and includes B33 merge `e9e0d4a5dc68f3a4ba7323ce78afc7584b695eee`; base main `aa59ccbc51cf2e3d640bbac500bc32f2fbdcc8dd` is the B32 closeout merge and includes B32 merge `5a5bb46b487d95853c064fb8843ce46ecc998b93`; base main `8f41c238bb0ef37acc1a947502f5836ce3511563` is the B31 closeout merge and includes B31 merge `71e1606512bd8895a5a37f20f02d7a2dc37391e8`; base main `898af1ad09afa5bf981cf849c12a3c1ae42a3f36` is the B30 closeout merge and includes B30 merge `9a4fbf8318bc4c83afed6def5cc2e1d4eb9eb0c4`; base `6fcd4ce` is the B29 merge `6fcd4ce5d4000316535aba924ac3ac11bb4fa491` and includes the B28 merge `b00de6af7e181d29e17361e7f41ad15d611b811b` and includes the B27 merge `51096b7`, B26 merge `425b10e`, B25 merge `b1c7ad9`, audit wave merge `4470274`, B21 slice 7 merge `b6ce2ee`, B21 slice 6 merge `e311ed6`, B21 slice 5 merge `7f88d4f`, B21 slice 4 merge, B21 slice 3 merge, B21 slice 2 merge, B21 slice 1 merge, B20 merge, B19 merge, B18 merge, B24 merge `0cd9c5c`, B23 merge `c504775`, B16 merge `dc05ff1`, PR #54 unslop UI and B15 merge `eb58b3f`).

- **Version:** 0.4.0, main `424467a1516fd15320dd6f2fb2474a0e357d30ac` after the v0.4.0 release merge (includes release PR #104 merge `424467a1516fd15320dd6f2fb2474a0e357d30ac`, B21 Option 2 merge `75a7571702fc93198deb2d09c44ba396f6c1d985`, B22 merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`, B07 merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`, B06 merge `43a7374887028cae27feb222765c462dab1ca9ec`, B04b merge `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`, B36 merge `d1a3f1962045cdbc9f01b6cc1d55226344fab428`, B35 merge `527914a4b1ef7d765bbe2130dc5c560adf053af3`, B34 merge `e3936cc31425b42777e511ac669e68ea6abee629`, B33 merge `e9e0d4a5dc68f3a4ba7323ce78afc7584b695eee`, B32 merge `5a5bb46b487d95853c064fb8843ce46ecc998b93`, B31 merge `71e1606512bd8895a5a37f20f02d7a2dc37391e8`, B30 merge `9a4fbf8318bc4c83afed6def5cc2e1d4eb9eb0c4`; annotated tag `v0.4.0` on `424467a`).
- **v0.4.0 release and hygiene closeout (2026-12-20, PR #104, merge `424467a1516fd15320dd6f2fb2474a0e357d30ac`):** version `0.4.0` in `package.json`, `web/package.json`, `web/package-lock.json` root and `packages[""]`, and `server/src/version.ts`; CHANGELOG `0.4.0` filled from merged PRs since v0.3.0 grouped Added/Changed/Fixed/Docs with `[Unreleased]` empty and compare/tag links; issue form placeholder and PR template counts (267 tests, 265 pass + 2 skipped CI, e2e 62) updated; README/INSTALL have no explicit version line (dynamic release badge). Release gate on committed head `16295cf` passed: 267/267 unit tests with local proved Rattle binaries (265 pass + 2 skipped in CI), typecheck, build, roles, e2e 62 checks, seeded render-check PASSED on free port 44151, design check baseline 2, web audit 0, markdown links 39 files/40 local links/0 broken, `git diff --check` clean; independent review resolved all must-fixes (PR #54 unslop UI bullet added, wrong PR citations corrected, release-check wording clarified). Release PR #104 CI green; main CI run `50691011899` green on `424467a` (two check-runs success); annotated tag `v0.4.0` pushed pointing to `424467a`; GitHub release `v0.4.0` published 2026-12-20T22:56:17Z at https://github.com/cayleb-james2008/stolos/releases/tag/v0.4.0, not pre-release, notes match CHANGELOG plus Upgrade line and evidence `267 tests, e2e 62, render-check pass`. Hygiene verified: only `main` branch after closeout cleanup, no open PRs/issues, `delete_branch_on_merge` true, issues on, wiki off, discussions off, homepage empty, description/topics unchanged, issue forms/config valid, 13 labels no duplicates, `docs/images/social-preview.png` tracked; custom social preview upload remains the one manual owner step. Live daemon `:4780` untouched and still v0.1.1.
- **Audit wave (2026-12-20):** diagnostic audit at `b6ce2ee` created ready items B25-B36
  (highest first) with baseline evidence in `.factory/AUDIT-2026-12-20.md`; no product code changed.
- **B25 (2026-12-20, PR #75):** state load/save safety is done. `Store.load()` only treats
  `ENOENT` as empty and rethrows other read errors so startup fails loudly and leaves existing
  `state.json` untouched; `Store.saveNow()` keeps a dirty flag cleared only after a successful
  write+rename and retries failed saves with bounded backoff (120 ms doubling to 2000 ms cap).
  `store.ts` 236 -> 267, `store.test.ts` 305 -> 382 (+3 tests), unit tests 215 -> 218; no schema,
  API or UI change.
- **B26 (2026-12-20, PR #76):** daemon shutdown now waits for and reaps the fx child. `AcpConn.close()`
  returns an idempotent exit Promise, keeps the 1500 ms SIGKILL timer referenced, and clears it on
  exit; `dispose()`/`Engine.dispose()` are async and await child exits; `main.ts` awaits
  `engine.dispose()` before any exit; `probeFxVersion()` escalates to a referenced SIGKILL after
  its timeout. New `daemon-shutdown.test.ts` adds 4 tests (218 -> 222 tests, 29 files);
  `acp.ts` 193 -> 210, `engine-fx.ts` 71 -> 91, `main.ts` 40 -> 45; no schema/API/UI change.
  Next item: B27 (approval resolution must survive close, cancel or reconnect during slow policy).
- **B27 (2026-12-20, PR #77):** approval resolution now survives close, cancel, connection exit and
  reconnect during a slow policy check. Resolving waiters stay visible in `rt.permissions` until
  the one `settlePermission` guard claims them; the original connection and turn are captured
  before awaiting policy; only that current live connection for the same active turn is answered
  or written, otherwise one cancelled `permission.resolved` is emitted and nothing is written.
  New `permission-race.test.ts` adds 4 tests (222 -> 226 tests, 30 files); `engine-permissions.ts`
  61 -> 153, `engine-runtime.ts` 188 -> 187, `engine-lifecycle.ts` 140 -> 145,
  `engine-operations.ts` 229 -> 235, server TS 7,093 -> 7,195 lines; no schema/API/UI change.
  Checks on B27 branch (PR #77): 226 tests (226/226 with proved gate and policy binaries; 224
  pass + 2 honest Rattle parity skips without binaries), focused permission-race 4/4, typecheck,
  build (283 ms), roles, e2e 43/43, seeded render-check PASSED (fake fx, `/compact`, free port
  55759; 4 renders + 2 reduced-motion runs), design check baseline 2 findings, `npm audit` 0 in
  `web/`; mutation reverts failed all 4 new tests; only expected 17 files changed.
- **B28 (2026-12-20, PR #78):** gate evaluation and emission now stay in turn order after a slow
  gate. `engine-turn.ts` adds a per-session Promise queue owned by each Engine; finish paths keep
  their sync cleanup and `turn.ended`, then run classification/emission/session update/compaction
  in turn finish order without changing receipts or verdicts. New `gate-order.test.ts` adds 1
  test (226 -> 227 tests, 31 files); `engine-turn.ts` 75 -> 93, `engine-types.ts` 215 -> 218,
  `engine-context.ts` 175 -> 176, `engine.ts` 299 -> 301, server TS 7,195 -> 7,219 lines; no
  schema/API/UI change. Checks on B28 branch (PR #78): 227 tests (227/227 with proved gate and
  policy binaries; 225 pass + 2 honest Rattle parity skips without binaries), focused gate-order
  1/1, typecheck, build (288 ms), roles, e2e 43/43, seeded render-check PASSED (fake fx,
  `/compact`, free port 59037; 4 renders + 2 reduced-motion runs), design check baseline 2
  findings, `npm audit` 0 in `web/`; mutation revert failed gate-order with reversed gate order;
  only expected 17 files changed.
- **B29 (2026-12-20, PR #79):** forged receipt fields and hidden shell writes can no longer fake or
  hide proof. ACP tool `kind`/`name` are validated and sanitized at ingestion; every receipt field
  is percent-escaped to one safe token so a forged kind/path/turn/stop/command cannot add a check
  line or change the verdict. Pipeline and `||` segments are scanned for writes while suppressing
  verify; only known verifier commands count as checks (arbitrary scripts and inline interpreter
  bodies do not, and write-capable inline bodies count as mutations). New tests +6 (227 -> 233
  tests, 31 files): gate receipt escaping/malicious fields, pipeline/`||` and inline/known-verifier
  units, and fake-fx `/forged-kind`; fake-fx/e2e check uses `node --test`. `gate.ts` 187 -> 214,
  `tools.ts` 221 -> 239, `shell-verdict.ts` 250 -> 247, `shell-verifiers.ts` 279 -> 338, server TS
  7,219 -> 7,324 lines, engine split 2,591 total/2,290 module lines; no schema/API/UI or `.rt`
  change. Checks on B29 branch (PR #79): 233 tests (233/233 with proved gate and policy binaries;
  231 pass + 2 honest Rattle parity skips without binaries), focused receipt/pipeline/inline tests
  41/41, typecheck, build (289 ms), roles, e2e 43/43, seeded render-check PASSED (fake fx,
  `/compact`, free port 43769; 4 renders + 2 reduced-motion runs), design check baseline 2
  findings, `npm audit` 0 in `web/`; mutation reverts failed each new test; only expected files
  changed.
- **B30 (2026-12-20, PR #80, merge `9a4fbf8318bc4c83afed6def5cc2e1d4eb9eb0c4`):** workspace file I/O rejects FIFOs, writes atomically and snapshots
  the executed edit. `openReadFileNoFollow` opens with `O_NONBLOCK` and rejects non-regular files
  with status 400 `Not a regular file` before reading (preview, ACP read, write pre-read).
  `performFsWrite` uses a same-directory exclusive temp file, preserves mode, checks same
  dev/ino (or absence), renames atomically and cleans the temp on failure; failed writes keep
  the original bytes (including >2 MB) and record no snapshot or edit. Preview-time snapshots
  were removed; snapshots come from bytes read at approval/execution time, refresh the same
  snapshot before an actual fs write, and are discarded for denied and no-op edits via
  `Store.deleteSnapshot`. Tests +8 (233 -> 241 tests, 31 files): FIFO preview/ACP read/write,
  failed 3 MB write, atomic overwrite mode/inode, no-op/rejected/pending-external-change
  snapshots; 5 mutation reverts failed each new test. `engine-writes.ts` 174 -> 293,
  `engine-permissions.ts` 153 -> 177, `engine-request.ts` 215 -> 211, `engine-tool-update.ts`
  87 -> 89, `engine-types.ts` 218 -> 209, `engine-context.ts` 176 -> 178, `engine.ts` 301 -> 272,
  `util.ts` 213 -> 215, `store.ts` 267 -> 271, `store-snapshots.ts` 81 -> 91, server TS 7,324 ->
  7,435 lines (51 files), engine split 2,591 -> 2,686 total/2,414 module. Owner decisions
  D-05 to D-14, B21 ProofDetail Option 2, wider shared layer stay and below-the-cap dead exports
  were resolved from Cayleb's "use your defaults"; B04b, B06, B07, B22 and B21 Option 2 are now done.
  Test-safety rule added: never `deepEqual` on Buffers; mutation scripts restore on `try/finally`
  and `SIGTERM`. Checks on B30 branch (PR #80): 241 tests (241/241 with proved binaries; 239 pass
  + 2 honest Rattle parity skips without binaries), typecheck, build, roles, e2e 43/43, seeded
  render-check PASSED (fake fx, `/compact`, free port 35329; 4 renders + 2 reduced-motion runs),
  design check baseline 2 findings, `npm audit` 0 in `web/`; independent reviewer safe after
  doc/records fixes; `git diff --check` clean; no host instability during checks.
- **B31 (2026-12-20, PR #82, merge `71e1606512bd8895a5a37f20f02d7a2dc37391e8`):** phone running composer controls no longer overlap at 390 px.
  `Composer.tsx` footer and left tools use `min-w-0`/`flex-1`; the right Stop/Steer group is
  `shrink-0`; the model button shrinks and truncates (`codex / …`); attach/model/Stop/Steer get
  phone-only 44 px targets (`max-sm:h-11 max-sm:min-w-11`), Stop is not shrunk, desktop classes
  are unchanged. Measured 390×844 before: model `67..235` (168×32), Stop `201..269` (69×32),
  overlap 33.9×32; after: model `81..181` (100×44), Stop `189..265` (77×44), Steer `273..361`
  (88×44), 0 overlap, 8 px gaps. 360 px after: model `81..151`, Stop `159..235`, Steer
  `243..331`, 0 overlap. `web/scripts/e2e.mjs` adds 5 measured checks (390 light/dark running
  and pending approval + 360 both), so e2e is 48 checks; `Composer.tsx` 291 -> 297,
  `e2e.mjs` 737 -> 842, web `src/` 10,904 -> 10,910. Fresh running/pending 390 light/dark
  screenshots reviewed. Checks on B31 branch (PR #82): `npm test` 241/241 with proved binaries
  (239 pass + 2 skipped without), typecheck, build, roles, e2e 48/48, seeded render-check
  PASSED on port 34605, design check baseline 2 findings, `npm audit` 0; independent reviewer
  safe to merge, no must-fix; test runner repeated the full set green. Live daemon untouched.
- **B32 (2026-12-20, PR #84, merge `5a5bb46b487d95853c064fb8843ce46ecc998b93`):** modal dialogs and phone sheets now contain focus and keep content
  reachable. New `web/src/lib/modal-focus.ts` (164 lines) saves the opener, focuses inside on
  open, traps Tab/Shift+Tab and stray focus, marks `#root` inert + `aria-hidden` while open,
  restores both on close and returns focus to the opener or remaining top layer.
  `dialog.tsx` (132 -> 157) applies it to shared `DialogContent`, adds `aria-modal="true"` and
  makes the close control 36×36 centered around the same 16 px icon with `aria-label="Close"`.
  `FocusSheet.tsx` (119 -> 143) applies the same layer to the phone Vaul drawer with
  `role="dialog"`/`aria-modal="true"` and trigger/open-focus restore, sizes the sheet body
  with `calc(96dvh - var(--snap-point-height, 0px))`, removes scrollport `pb-24` so `h-full`
  bodies get the full visible height, and marks the scroll body `data-vaul-no-drag` +
  `touch-pan-y` so wheel/touch scroll while handle drag still changes snaps. Desktop
  `MorphingDialog` unchanged; no new dependency. Measured 390×844 before -> after: close 16×16 ->
  36×36; Settings/Palette/Sessions Tab escape -> contained (Settings 12/12, Palette 8/8, drawer
  14/14 cycles); root inert/aria-hidden false/null -> true/true and restored on close; Proof
  sheet scroll range 0 (`clientHeight=scrollHeight=791`, bottom y=958..998) -> 278 (wheel and
  touch reach `scrollTop=278`, bottom y=680..720); long Files inner scroll range 1260; handle
  drag drawer top 354.5 -> 33.8 full snap -> 354.5; `New run` 366×36 fully visible at open (review
  must-fix after first `pb-24` fix). `e2e.mjs` 842 -> 1175 (+6 checks, 48 -> 54); web `src/`
  10,910 -> 11,123. Checks on B32 branch (PR #84): `npm test` 241/241 with proved binaries (239
  pass + 2 skipped without), typecheck, build, roles, e2e 54/54, seeded render-check PASSED on
  free port 34785, design check baseline 2 findings, `npm audit` 0; fresh 390 light/dark
  screenshots reviewed; independent reviewer re-reviewed final diff SAFE TO MERGE, no must-fix;
  test runner repeated the full set green. Live daemon untouched (v0.1.1).
- **B33 (2026-12-20, PR #86, merge `e9e0d4a5dc68f3a4ba7323ce78afc7584b695eee`):** GitHub CLI secrets are refused and local data is private.
  `util.ts` (215 -> 256) adds a case-insensitive `.config/gh` path-sequence guard to root and
  path secret checks (lexical and resolved; all files under `.config/gh` blocked while normal
  `gh/notes.txt`, `.config/other/foo.yml` and `config/gh/hosts.yml` stay readable), plus
  `ensurePrivateDir`, `writePrivateFileSync` and `appendPrivateFileSync`. `store.ts` (271 -> 276)
  creates/tightens the data dir 0700 and writes state/temp 0600; `store-events.ts` (437 -> 444)
  makes `sessions` 0700 and log/compact temp/final 0600; `store-snapshots.ts` (91 -> 100) makes
  `snapshots` and session dirs 0700 and temp/final 0600; `engine-connection.ts` (137 -> 140)
  makes `logs` 0700 and pre-creates/tightens the fx log 0600. Existing 0755 data dir is tightened
  on open without failing startup on a permission error. Measured before -> after:
  `isSecretWorkspacePath(root, root/.config/gh/hosts.yml)` false -> true,
  `isSecretWorkspaceRoot(root/.config/gh)` false -> true, preview leaked `oauth_token` -> null
  with no `onBefore`, ACP read/write allowed -> blocked/file unchanged/no snapshot/restore
  refused, search 0 `.config/gh` hits; under umask 022 data dirs 755 -> 700 (existing 0755 ->
  700), state/session log/compacted log/snapshot/fx log 644 -> 600. New
  `server/test/private-data.test.ts` (115 lines) plus secret tests in tools/store/diff/search/
  engine/fake-fx: unit tests 241 -> 245 (31 -> 32 files), server TS 7,435 -> 7,500 lines (51
  files), web/e2e unchanged. Mutation reverts fail 4 secret tests and the mode test. Checks on
  B33 branch (PR #86): `npm test` 245/245 with proved binaries (243 pass + 2 skipped without),
  typecheck, build, roles, e2e 54/54, seeded render-check PASSED on free port 44135, design
  check baseline 2 findings, `npm audit` 0; independent reviewer SAFE TO MERGE, no must-fix;
  test runner repeated the full set green. Live daemon untouched (v0.1.1).
- **B34 (2026-12-20, PR #88, merge `e3936cc31425b42777e511ac669e68ea6abee629`):** dropped session log writes are visible and the lesson helper is
  bounded. `store-events.ts` (444 -> 476) returns a structured append result, adds `logStatus()`
  with `incomplete`/`droppedEvents`/`error`, and clears the failure state on the next successful
  append; `store.ts` (276 -> 282) exposes it. `engine-events.ts` (105 -> 133) still broadcasts
  live events, emits one non-persisted warning `notice` on the first failed append of an episode,
  and on recovery persists a warning notice with the missed count; `server.ts` (270 -> 271) and
  `engine-state.ts` (20 -> 21) expose `logs` in `/api/health` and `/api/state`. `fleet.ts`
  (83 -> 172) runs `addLesson` with an explicit 15 s timeout, SIGTERM then SIGKILL after 100 ms,
  a shared 1 MB stdout+stderr cap, a 250 ms hard-close safety net and bounded failure output.
  Measured: with the `sessions` path blocked, live events still show and one warning notice
  appears while health/state report `incomplete: true`, `droppedEvents: 2` and the error; disk
  lacks both dropped events. After restore, the next emit persists, the flag clears to
  `{ incomplete: false, droppedEvents: 0, error: null }`, and a persisted recovery notice reports
  `2 earlier events were not saved`. Default stubborn helper resolved in 15,120 ms with no live
  child; noisy helper over the test cap resolved promptly with capped failure output and no
  live child. New `event-log-health.test.ts` and `lesson-helper.test.ts` (99 lines each, +4
  tests); unit tests 245 -> 249 (32 -> 34 files), server TS 7,500 -> 7,657 lines (51 files),
  engine split 2,689 -> 2,718 total (2,446 module), web/e2e unchanged. Mutation reverts fail the
  event-log test 1/1, timeout test 1/3, noisy test 1/3 and SIGKILL-downgrade tests 2/3. Checks
  on B34 branch (PR #88): `npm test` 249/249 with proved binaries (247 pass + 2 skipped without),
  typecheck, build, roles, e2e 54/54, seeded render-check PASSED on free port 44137, design
  check baseline 2 findings, `npm audit` 0; independent reviewer SAFE TO MERGE, no must-fix;
  test runner repeated the full set green. Live daemon untouched (v0.1.1).
- **B35 (2026-12-20, PR #90, merge `527914a4b1ef7d765bbe2130dc5c560adf053af3`):** first-run folder picker and Stop/steer are covered end to end in
  `web/scripts/e2e.mjs` (1,175 -> 1,315 lines, +3 checks, e2e 54 -> 57) with no product behavior
  change. New checks: empty start plate opens real `FolderBrowser`, picks a temp workspace under
  home, clicks `Open this workspace`, asserts stored path/name, new empty idle run, workspace in
  sidebar and enabled composer, then removes the project/temp dir; `/stuck` started through the
  real composer receives steer through the real `Steer` button with server `turn.steered` and UI
  text plus `Steer` marker; real `Stop` waits for `turn.cancel.requested` and cancelled
  `turn.ended` (default 15 s grace), then asserts Stop/Steer gone, Send visible, composer enabled,
  session idle and a follow-up prompt runs to `end_turn`. Mutation proofs in a scratch copy:
  broken FolderBrowser pick failed `picked workspace is stored with its real path`, broken Stop
  failed `Stop requests a cancel` after steer passed, broken steer failed `server records
  turn.steered with the composer text while the turn runs`; all breaks removed. Checks on B35
  branch (PR #90): `npm test` 249/249 with proved binaries (247 pass + 2 skipped without),
  typecheck, build, roles, e2e 57/57, seeded render-check PASSED on free port 44237, design
  check baseline 2 findings, `npm audit` 0; independent reviewer approved, no must-fix. Live
  daemon untouched (v0.1.1).
- **B36 (2026-12-20, PR #92, merge `d1a3f1962045cdbc9f01b6cc1d55226344fab428`):** a fresh checkout now serves the setup page, and docs match the app. `server/src/static-serving.ts` (106 -> 117 lines) checks for a usable static root before `resolveWithin`, so a missing/unusable `FLEET_IDE_WEB` serves 200 HTML with "web screen is not built yet" at `/`, 404 for other paths, and 403 only for escapes under a real root. New tests: `a missing FLEET_IDE_WEB directory serves setup HTML at the root` and `server/test/docs-claims.test.ts` (51 lines) pinning README/INSTALL `curl`, shell edit no-diff/no-restore wording, CI triggers, Host/Origin behavior and CONTRIBUTING setup-page wording. Docs corrected in README, INSTALL, CONTRIBUTING, CODING_STANDARDS and AGENTS (test count 251). Revert proofs: removing the early root check failed the new test with `403 !== 200`; reverting README CI wording failed the doc test. Checks on B36 branch (PR #92): `npm test` 251/251 with proved binaries (249 pass + 2 skipped without), typecheck, build, roles, e2e 57/57, seeded render-check PASSED on free port 32817, design check baseline 2 findings, `npm audit` 0, markdown links 39 files/40 links/0 broken. Live daemon untouched (v0.1.1). Audit wave B25-B36 is complete (12 items); next queued honesty items, not started: B04b, B06, B07, B22, B21 ProofDetail Option 2.
- **B04b (2026-12-20, PR #94, merge `4f049dd207b34fa5b73a8bd45678d1f2ef3bee26`):** Settings copy now matches docs and the enforced permission path. High-leverage reason: the app told users two wrong things: a theme name docs do not use (Paper / Night vs Day Press / Night Press) and a mode claiming "Full access never asks" when shell approval still depends on fx requests and Stolos policy. Copy-only changes in `SettingsDialog.tsx`, `README.md` and ADR 0002: labels System / Day Press / Night Press; hint "System is the default and follows your desktop scheme. Day Press is the light theme; Night Press is the dark one."; shared permission sentence "Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy." Internal ids/storage unchanged, no behavior/default change, PR #54 look unchanged. Implements O-12 (permission-mode wording, D-12) and O-13 (theme naming, D-13). New e2e assertions (59 checks) verify rendered Settings theme names, exact permission copy, light/dark apply and reload persistence; `docs-claims.test.ts` (71 lines, same 251 tests) pins README/Settings/ADR agreement. Mutation proofs: old theme copy fails e2e `Settings names Day Press and Night Press`; old permission copy fails e2e `Settings uses the agreed permission-mode copy`; old Settings copies and old ADR line fail docs-claims. Reviewer's one must-fix (ADR 0002 still said System / Paper / Night) was fixed and pinned. Checks on B04b branch (PR #94): `npm test` 251/251 with proved binaries (249 pass + 2 skipped without), typecheck, build, roles, e2e 59/59, seeded render-check PASSED on free port 34161, design check baseline 2 findings, `npm audit` 0, links 39 files/40 links/0 broken. CI on PR #94 green (verify 36s, browser 4m37s). Live daemon untouched (v0.1.1).
- **B06 (2026-12-20, PR #96, merge `43a7374887028cae27feb222765c462dab1ca9ec`):** vault memory path handling is done. Setting `vaultPath` (state.settings.vaultPath, `/api/state`, validated `POST /api/settings`) and env `FLEET_IDE_VAULT` with default `~/Work/vault`; saved setting > env > default. Settings → Method → Vault path shows the real default and inline error alert. Absent files omit their section and placeholder text is removed. Project-note instruction removed from kernel rule 1, rule 12 and Orient hint (no reader exists; adding one would be a new memory system). Configured relative, missing non-default, secret, unreadable or unsafe paths fail visibly with status 400 using existing secret-root/private-file helpers; default missing vault stays optional; prompt built before fx spawn/logs. README/INSTALL document requirement, setting/env, default, precedence and failure behavior. Lesson recording still uses the fleet helper (read path only). `method.ts` 80 -> 211, `store.ts` 282 -> 296, `SettingsDialog.tsx` 297 -> 352, server 7,668 -> 7,832 lines (51 files), web `src/` 11,123 -> 11,198; unit tests 251 -> 258 (35 files unchanged). Revert proofs failed placeholder leak, project note, absent section, relative path, secret vault, API refusal, engine wiring, UI control, UI default helper and README doc claim. Checks on B06 branch (PR #96): `npm test` 258/258 with proved binaries (256 pass + 2 skipped without), typecheck, build, roles, e2e 60/60, seeded render-check PASSED on free port 45913, design baseline 2, web audit 0, links 39 files/40 links/0 broken. CI on PR #96 green (verify 44s, browser 4m39s). Reviewer must-fixes (stale README test counts, UI default revert proof) fixed and re-reviewed safe-to-merge. Live daemon untouched (v0.1.1).
- **B07 (2026-12-20, PR #98, merge `e11267bbc1d4b563bf6b19de5f1a28658def1526`):** real `fx` login guidance and real-engine smoke are done. No login probe, token read, or network call added; `fx.ready` still means binary exists and is executable. Start page neutral line, README and INSTALL state: "Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error." Missing/non-executable warning stays gated by `state.fx.ready === false` and now says not found or not executable, install fx, restart; Sidebar copy matches. Optional local `npm run smoke:fx` (`scripts/smoke-real-fx.mjs`, 199 lines) uses an isolated daemon on a free port, temp workspace/data and empty temp vault under `~/Work/scratch`, nonexistent temp web root, skips exit 0 before scratch/spawn when fx is missing/non-executable, requires end_turn+idle, is documented in README/INSTALL/AGENTS/header and never runs in CI. Real fx exists (`fx 0.0.21` at `/home/cayleb/.local/bin/fx`); smoke on 2026-12-20 completed one isolated turn (`end_turn`, `idle`, `PASSED: real fx smoke completed one isolated turn`, exit 0; agent reply began with a skill discovery warning about `~/.agents/skills/omarchy` links, clipped at 500 chars). New `fx-guidance.test.ts` (2) and `fx-smoke.test.ts` (2), extended `engine-guards.test.ts` (executable/missing/chmod-644), `docs-claims.test.ts` (README both sections/INSTALL/StartPlate/CI exclusion), e2e 61 checks; `StartPlate.tsx` 68 -> 72, README 221 -> 224, INSTALL 85 -> 95, AGENTS 90 -> 91, unit tests 258 -> 262 (35 -> 37 files), server 7,832 lines unchanged, web `src/` 11,198 -> 11,202. Revert proofs failed start copy, warning gate, non-executable readiness, README wording, smoke skip exit and smoke vault isolation. Checks on B07 branch (PR #98): `npm test` 262/262 with proved binaries (260 pass + 2 skipped without), typecheck, build, roles, e2e 61/61, seeded render-check PASSED on free port 56887, design baseline 2, web audit 0, links 39 files/40 links/0 broken. CI on PR #98 green (overall ~4m28s; verify 42s; browser 4m22s). Reviewer must-fixes (smoke empty vault fell back to default vault; header network overclaim; stop reason too loose) fixed and re-reviewed safe after full gate; test runner found docs-claims only needed one README copy, strengthened to require both sections and proved single revert fails. Live daemon untouched (v0.1.1).
- **B22 (2026-12-20, PR #100, merge `a0cac50399d4b489fb0c291cd94a03c888f481a3`):** ACP and feature honesty done. D-05: no coordinator; right-rail delegate heuristic/count removed, `Skills` section with "Solo run. Stolos runs one agent per run and does not create subagents."; README limits and GLOSSARY narrowed to solo runs (planned coordinator and Delegate entries removed). D-06: inbound ACP stays at 3 methods unchanged; unknown `session/update` variants emit one visible `warn` notice per variant per runtime episode naming the variant (`Unknown ACP session/update variant "<name>" was ignored.`) through the existing notice/event-log path; known variants unchanged. README/GLOSSARY state the 3 methods and notice behavior. New `acp-honesty.test.ts` (+3 tests), `docs-claims.test.ts` 123 -> 139, `fake-fx.mjs` 873 -> 884, `e2e.mjs` 1,363 -> 1,375 (+1 check, e2e 62), unit tests 262 -> 265 (37 -> 38 files), `engine-notifications.ts` 75 -> 84, `engine-types.ts` 209 -> 210, `engine-runtime.ts` 187 -> 188, `RightRail.tsx` 205 -> 201, `README.md` 224 -> 226, `GLOSSARY.md` 88 -> 86, server 7,843 lines (51 files), web `src/` 11,198. Revert proofs failed silent unknown return, dedupe removal, shared set across runtimes, old right-rail copy and reverted README ACP sentence. Checks on B22 branch (PR #100): `npm test` 265/265 with proved binaries (263 pass + 2 skipped without), typecheck, build, roles, e2e 62/62, seeded render-check PASSED on free port 35633, design baseline 2, web audit 0, links 39/40/0. CI on PR #100 green. Live daemon untouched (v0.1.1).
- **B21 ProofDetail Option 2 (2026-12-20, PR #102, merge `75a7571702fc93198deb2d09c44ba396f6c1d985`):** last B21 layering edge inverted. `ProofDetail` stays in `web/src/ide/`; `TurnProof` takes required `renderProof: ProofRenderer`, passed from `Transcript` (lazy `ProofDetail` component) through `FleetThread` -> `FleetCtx` -> `PartProof`/`TurnProof`; `FleetCtx` is null-default with a clear missing-context error. Fleet -> ide import edges 1 -> 0 (`TurnProof.tsx:5` lazy `@/ide/ProofDetail` removed), 3 ide -> fleet edges remain (`PermissionCard`/`RunChanges` -> `DiffView`, `Transcript` -> `FleetThread`). New `server/test/web-layering.test.ts` (+2 tests; zero-edge scan and `tsc` missing-prop fixture); e2e proof check explicitly asserts Checks/Edits/Raw receipt and Escape close (62 checks); roles still credits Cult UI `Expandable` at `src/ide/ProofDetail.tsx`. Main-vs-branch opened proof sheet screenshots at 1440x900 and 390x844 light/dark byte-identical (4/4). Unit tests 265 -> 267 (38 -> 39 files), `TurnProof.tsx` 28 -> 37, `FleetThread.tsx` 117 -> 119, `FleetParts.tsx` 234 -> 241, `Transcript.tsx` 26 -> 30, `e2e.mjs` 1,375 -> 1,378, web `src/` 11,198 -> 11,220, server 7,843 unchanged. Revert proofs failed reintroduced fleet -> ide import (count 1), optional `renderProof` (type error and type fixture), and `renderProof={() => null}` (e2e proof dialog did not open). Checks on B21 Option 2 branch (PR #102): `npm test` 267/267 with proved binaries (265 pass + 2 skipped without), typecheck, build, roles, e2e 62/62, seeded render-check PASSED on free port 41495, design baseline 2, web audit 0, links 39/40/0. CI on PR #102 green. Live daemon untouched (v0.1.1).
- **B37 evidence-linked Retro lessons (2026-12-20, PR #106, merge `fc91016eefe8aaac03c562e961ef199627e8bcee`):** structured lessons now live in vault `lessons.json` (`id`, `evidence` with real session/turn and optional proof/receipt/`file:line`, `kind`, `scope`, `status`, `seen_in`); a generated `lessons.index.md` holds one line per accepted lesson with a hard 50-line cap, 160 characters per line and a stated ~2,000-token budget, loaded at session start while full bodies load on demand. Existing `lessons.md` prose stays byte-for-byte readable/editable and still injects through the legacy ranked section. New `server/src/lessons-io.ts` 177, `lessons-model.ts` 92, `lessons-retro.ts` 256, `lessons-trace.ts` 115, `lessons.ts` 168, `routes/lessons.ts` 36; `method.ts` 211 -> 241, `server.ts` 279 -> 282; `server/src/main.ts` passes an optional `onSessionEnd` callback so closing/removing a session captures proposals automatically (bare engine tests stay side-effect free). Deterministic extraction covers gate FAILED/NEEDS_CHECK, unknown-update/warning notices, real permission rejection (`reject_once`), failed tools and error/cancelled turns; evidence-or-drop validates real turn ids, exact gate proof/receipt and exact tool `rawInput.path`+`line`; turn-only evidence with no gate is valid. A lesson seen in 2+ separate sessions proposes a check or policy rule with target and why, stays proposed, never auto-installs; a new promotion on an accepted lesson returns it to the default Proposed inbox and removes its index line until re-accepted, and `why` refreshes on later sessions. The Lesson inbox (`RetroDialog.tsx` 75 -> 177 plus `LessonRow.tsx` 147) defaults to Proposed newest first, shows evidence links and promotion text, loads full body on demand, Accept is one click, Reject requires a short reason; missing default vault shows an empty inbox (CI-caught fix `8fd794e`) while configured missing/corrupt/unsafe vault paths error clearly with no partial write. `B37-B40` records and D-15 are in the feature PR; B38-B40 are queued only. New `lessons.test.ts` 375 lines (+10 tests; 277 total, 40 files), e2e 62 -> 64 checks (UI inbox opens, two seeded proposals with evidence links, Accept writes `lessons.index.md`, existing Settings default vault assertion kept), server 7,843 -> 8,750 lines (51 -> 57 files), web `src/` 11,220 -> 11,452 lines. Checks with proved binaries: 277/277 unit tests (275 pass + 2 skipped in CI), typecheck, build, roles, e2e 64, seeded render-check PASSED on free port 38619 and absent-default-vault port 48327, design baseline 2, web audit 0, links 39 files/40 links/0 broken, `git diff --check` clean; all six revert proof groups failed when mutated and restored green; independent reviewer approved after must-fixes (gate-less evidence, exact `file:line`, permission rejection, promotion visibility, split under 300 lines, e2e default assertion), independent test runner reran the full gate and revert proofs; PR #106 CI run `50699322176` green and main CI green on `fc91016`; live daemon `:4780` untouched (v0.1.1).
- **B38 proof contract before edit (2026-12-20/21, PR #108, merge `8d7b154fb460fd1d6ad2b1990fa13707416d46c0`):** turns can carry an optional `done_contract` with the exact user request from the turn message, 1-3 observable criteria, each with an exact check command or workspace-relative artifact, a real baseline captured before the first edit (tool, shell and bare inbound fs write paths all call the same edit-start baseline capture), and post-last-edit evidence. The method prompt asks for a compact `<done_contract>` JSON block only on non-trivial edit tasks; pure questions and tiny edits have no contract and keep legacy behavior. The proved Rattle gate and TS mirror return `VERIFIED`, `NOT VERIFIED` or `INCONCLUSIVE` for contract receipts (missing baseline, error/unmapped evidence, malformed receipts and missing exit codes are `INCONCLUSIVE`; zero-edit/no-op contracts are `NOT VERIFIED`; legacy receipts still return the old verdicts). New `done-contract.ts` 162, `gate-receipt.ts` 184, `gate.ts` 196, Rattle `main.rt` 311, `DoneContractBlock.tsx` 92; proof sheet shows contract request/criteria/baseline/evidence first and folds raw checks on demand for contract turns while the legacy proof layout and B21 `renderProof` path stay; run header shows a compact contract line; new verdict stamps and labels; seeded eval fixture includes the deliberate no-op regression; fake fx adds contract verified/artifact/bad-patch/no-baseline/no-mapping/noop/fs-bare and pure-question cases; parity table covers 13 contract cases plus legacy verdicts with clear mismatch messages. Overhead on the 6-task seeded set: ~0.01 ms added engine work per turn vs ~16-23 ms typical seeded edit turn (0.05%, below 20%); ~118.3 tokens/turn estimate (method prompt 91.5 + contract block 26.8 at ~4 chars/token; fake fx usage fixed). Closeout option chosen under D-15: structured agent block plus engine-owned request/baseline/evidence and receipt-level three-state verdict, because it makes the real ask and proof visible first without adding a form, keeps tiny edits/pure questions frictionless and preserves every old receipt. Checks on B38 branch: 300/300 unit tests with proved binaries (43 files; 297 pass + 3 skipped in CI), typecheck, build, roles, e2e 68 checks, seeded render-check PASSED on free port 32833, design baseline 2, web audit 0, `npm run core:prove` passed (`46c46d82…` binary, `532dbf13…` theorem), `git diff --check` clean; all five revert proof groups failed then restored green; independent reviewer safe-to-merge after must-fixes (fs-write baseline, pending-mutation contract rejection, malformed receipts, mobile header row); PR #108 CI run `50708505529` green; live daemon `:4780` untouched (v0.1.1).
- **Running product:** daemon `127.0.0.1:4780` (live owner daemon left on v0.1.1 on purpose), React
  screen on `@assistant-ui/react`, `fx acp` engine, GTK3/WebKit2GTK window launcher.
- **Checks on B26 branch (PR #76, historical):** 222 tests (222/222 with proved gate and policy binaries;
  220 pass + 2 honest Rattle parity skips without binaries), focused shutdown 4/4, typecheck,
  build (320 ms), roles, e2e 43/43, seeded render-check PASSED (fake fx, `/compact`, free port
  43631; 4 renders + 2 reduced-motion runs), design check baseline 2 findings (`overused-font` on
  Geist/Geist Mono, accepted), `npm audit` 0 in `web/`; only the expected 18 files changed, no
  orphan processes/temp dirs. CI on the PR/merge tracked separately; CI takes about 4 minutes
  (verify ~30 s, browser job ~4 min).
- **Checks on B25 branch (PR #75, historical):** 218 tests (218/218 with proved gate and policy binaries;
  216 pass + 2 honest Rattle parity skips without binaries), typecheck, build (297 ms), roles,
  e2e 43/43, seeded render-check PASSED (fake fx, `/compact`, free port 57931; 4 renders + 2
  reduced-motion runs), design check baseline 2 findings (`overused-font` on Geist/Geist Mono,
  accepted), `npm audit` 0 in `web/`; only the expected 14 files changed. CI on the PR/merge
  tracked separately; CI takes about 4 minutes (verify ~30 s, browser job ~4 min).
- **Checks on B21 slice 7 branch (PR #73, historical):** 215 tests (215/215 with proved gate and
  policy binaries present; 213 pass + 2 honest Rattle parity skips in CI where no binaries
  exist), typecheck, build, roles, e2e 43/43 after B16, seeded render-check PASSED (fake fx,
  `/compact`, free port 59777), design check baseline 2 findings (`overused-font` on Geist/Geist
  Mono, accepted), design label check 2/2, direct Radix dependencies 0 (Base UI is the one
  primitive base; remaining `@radix-ui/*` are transitive via `@assistant-ui/react` `radix-ui`,
  `cmdk`, `vaul`).
- **Architecture:** server `server/src/` (57 TypeScript files, 8,750 lines after B37; 51 files, 7,843 lines before B37; 8,687 before B37's engine/method/server edits; 7,832 after B07/B06; 7,668 after B36; 7,657 after B34; 7,500 after B33; 7,435 after B30; HTTP `server.ts` 282 after B37 (279 after B06; 271 after B34), 270 after B21 slice 1 moved project file/search read routes to `routes/projects.ts` 80; engine
  facade `engine.ts` 272 plus 17 `engine-*.ts` modules (2,446 lines; 2,718 total after B34); engine context
  types live once in server-side `engine-types.ts` 209 lines as `EngineContext` with `EngineHost`,
  `EngineEmit`, the 12 `*Ctx` `Pick` aliases across 11 engine modules and `EngineStateCtx` (B21 slice 5), and
  `engine-context.ts` is 178 lines), store/events,
  gate/policy bridges, shell classifier, run search, paging); `shared/tool-input.ts` 19 lines
  holds the common tool-input lookup/join used by server `diff.ts` 207 and web `lib/tools.ts` 68,
  and `shared/search-text.ts` 13 lines holds the common search flatten/snippet window used by
  server `run-search.ts` 292 and web `lib/search.ts` 36 (both pairs keep their real differences;
  wider shared layer stays as is per the 2026-12-20 decision); B21 slice 4 reviewed `web/src/lib/tools.ts` (68),
  server `shell*.ts` (1,054 across 6 files) and `shell/fleet_ide_window.py` (128); the orchestrator closed
  placement as Option 1 and all placements stay unchanged (rationale and scope in BACKLOG B21); B21 slice 6 moved shared `web/src/ide/Marks.tsx` (76 lines) to `web/src/components/Marks.tsx` (byte-identical exports), leaving 4 cross-folder edges between `ide/` and `components/fleet/` (3 screen-to-component, 1 lazy `TurnProof` -> `ProofDetail`); B21 slice 8 (ProofDetail Option 2) removed that last reverse edge with the required `renderProof` prop (0 `components/fleet/` -> `ide/` imports, 3 `ide/` -> `components/fleet/` imports remain; `ProofDetail` stays in `ide/` with its Cult UI screen credit; guarded by `server/test/web-layering.test.ts`); B21 slice 7 recorded the 53-prop `AppScreenProps` inventory (full table in BACKLOG B21), replaced `themeMode`/`theme`/`setThemeMode` with `appTheme: AppTheme` from `useAppTheme` (53 -> 51 props; leaf props unchanged), and made the state-view rule explicit in ARCHITECTURE.md; web `web/src/` (11,452 lines after B37; 11,220 after B21 Option 2; 11,198 after B22/B06; 11,202 after B07; 11,123 after B32; 10,910 after B31; `StartPlate.tsx` 72, `Sidebar.tsx` 217, `modal-focus.ts` 164, React + Vite + Tailwind 4,
  Kairos token sheet 527 lines); Rattle `core/rattle/src/main.rt` (178) and
  `core/rattle/policy/policy.rt` (236, proved permission kernel v1 with TS fallback).
- **What works end to end (seen in audit and tests):** workspace add/open, run create, prompt,
  streamed transcript, permission cards (keyboard too), file snapshots/restore, Changes sheet,
  proof sheet and replay, paged long-run replay with live tail, This run / All runs search,
  attachments, settings/config, slash commands, second-window sync, background approval/finish
  toasts, phone sessions drawer, reconnect after daemon restart, fake-fx browser suite and renders.
- **Top owner-visible gaps:** none from the completed items; B21 ProofDetail Option 2 fixed the last fleet -> ide layering edge (0 fleet -> ide imports, 3 ide -> fleet imports, no visual or behaviour change). B37 closed the evidence-link/memory gap with structured lessons and the injected index; B38 proof contract before edit, B39 replay-linked proof ledger and B40 risk-tiered autonomy are queued and not started. Fixed in B22: right-rail delegate count removed, solo-run copy in README/GLOSSARY/right rail, 3 inbound ACP methods stated, unknown `session/update` variants get one visible warning notice per variant per runtime episode naming the variant (D-05 and D-06 implemented). Fixed in B07: honest binary/login copy on start page/README/INSTALL, warning behavior unchanged, optional local real-fx smoke documented and run once locally (D-08 implemented). Fixed earlier in B06: configurable vault path (`vaultPath` setting / `FLEET_IDE_VAULT`, default `~/Work/vault`), absent-file placeholders removed, project-note instruction removed, invalid paths fail visibly (D-07 implemented); Settings theme
  names and permission-mode copy (B04b; O-12 and O-13 implemented), empty-run search (B01), phone header 135 px
  at 390×844 (B03), all-runs plain proof snippets (B05), background-toast e2e flake (B17),
  Settings real host:port (B04), secret workspace roots refused (B08; final-component TOCTOU closed
  in B15, parent-directory swaps still check-based, finite block list).
- **Known flake:** background-toast e2e fixed in B17; CI e2e passed after fix on PR #49.
- **Top reliability/security gaps:** parent-directory symlink swaps between check and open still
  rely on `resolveWithin` (final-component swaps now closed by `O_NOFOLLOW`); process-group kill
  leaving fx grandchildren remains a separate later item. Fixed in B18: gate and policy bridge
  calls on runtime paths use async spawn with the same 5 s / 8 s timeouts, parsing, fallback
  labels and private temp cleanup, so a slow kernel cannot block HTTP or SSE. Fixed in B24:
  collapsible, dialog and controllable state moved to Base UI with no visual change; the three
  direct Radix packages were removed from `web/package.json` and ADR 0012 records Base UI as
  the one primitive base dated 2026-12-20. Fixed in B23: `docs/DESIGN.md` records the quiet workbench tokens/motion/
  taste rules, ADR 0012 records free design tooling, `npm run design:check` gives an Impeccable
  baseline (2 accepted findings, not a CI gate), `npm run design:label-check` guards the B12
  policy label at 390px, and the phone meta row stays one line when the label is present. Fixed
  in B16: missing behavior tests cover method prompt/vault memory, web
  lib helpers, lesson side effects, product-rules skipped controls and e2e Load earlier history /
  live tail. Fixed in B34: session log append failures set `logs.incomplete` in
  `/api/health` and `/api/state`, emit a live warning notice and persist a recovery warning on
  the next successful append; the lesson helper is bounded at 15 s with SIGTERM/SIGKILL
  escalation and a 1 MB output cap. Fixed in B15: permission options validated before waiter registration,
  steer waiters time out (15 s default) and clean up on timeout/cancel/close, and fs reads/writes
  open with `O_NOFOLLOW` and refuse final-component symlink swaps. Fixed in B14: launcher records
  and stops nohup pids after validating they are our daemon, falls
  back explicitly from failed systemd-run, and status reports systemd/nohup/unknown mode. Fixed in
  B13: gate/policy fallback tests cover timeout, non-zero exit, malformed stdout and malformed
  request for both kernels (no production gap found). Fixed in B29: forged receipt fields cannot
  inject checks, pipeline/`||` writes are recorded, and arbitrary scripts/inline interpreter
  bodies are not checks. Fixed in B12: permission.resolved events and
  replay carry policy source/hash, with a small `Policy: Rattle core · <hash8>` or `Policy: mirror`
  label in ChatHeader meta (390px label fit verified in B23). Fixed in B11: SSE per-client queued bytes capped at 1 MB, slow clients
  closed and reconnect/resync honestly. Fixed in B10: compacted event log cached by file stamp
  with bounded caches and chunked tail reads for search. Fixed in B09: gate temp dir/files are
  owner-only (0700/0600). PR #54 unslop UI pass is on main and must not be reverted.
- **Rattle status:** gate + policy permission slice are Bazel-proved locally (gate binary
  `5d251fdc…`, theorem `87cc3773…`; policy binary `cfdb2eed…`, theorem `da08432e…`). Theorem
  covers the MIR proof of the programs plus logic/stdlib/backend chain; compiler, AnTT checker and
  unproved stdlib stay trusted; parity is tested, not proved. CI has no Rattle binaries and never
  claims `rattle`. Remaining plan slices (secret path, check-tool, image bounds, receipt/recovery,
  coordinator) are not started.
- **Owner decisions:** D-05 to D-14, B21 ProofDetail Option 2, the wider shared layer stay and
  below-the-cap dead exports were resolved on 2026-12-20 from Cayleb's "use your defaults"
  (Cayleb can overrule); see `DECISIONS.md`.

## Where things stand by surface

| Surface | State |
| --- | --- |
| Daemon HTTP/SSE + store | Working, guarded; has synchronous full-log cost and minor hardening gaps; `.config/gh` secret and data dirs/files 0700/0600 after B33; dropped log appends shown by live warning and `logs.incomplete` in health/state, recovery notice persisted, lesson helper bounded after B34 |
| Engine/ACP | Working with fake fx and wired for real `fx`; 3 inbound ACP methods stated in README/GLOSSARY, other inbound requests get method-not-implemented, unknown `session/update` variants emit one visible warning notice per variant per runtime episode naming the variant (B22); no real-fx CI |
| Rattle gate + policy | Proved locally, TS mirror fallback honest; policy source label shown in ChatHeader when a permission decision carries source/hash (B12/B23) |
| Web run view | Working incl. paging/search/dialogs (Base UI primitives after B24); proof sheet receives the lazy `ProofDetail` renderer as a required prop with zero fleet -> ide imports and unchanged proof rendering (B21 Option 2); modal dialogs and phone drawer trap focus, restore focus, inert root and scroll all content at the 62% snap (B32); phone header compact at 135 px/390 px (B03); phone running composer controls do not overlap at 390 px with 44 px targets (B31); empty-run search fixed (B01); Settings shows real daemon port (B04) and the Vault path control with default `~/Work/vault` (B06); start page states fx binary check and login responsibility without a healthy-binary warning (B07); right rail states solo runs with no delegate count (B22); all-runs proof snippets plain (B05) |
| Proof/changes/files/snapshots | Working, e2e covered; non-blocking non-regular file rejection, atomic temp writes and execution-time snapshots (B30); `.config/gh` refused by preview/search/ACP/snapshots (B33); final-component opens use `O_NOFOLLOW`; parent-directory swaps remain check-based; Rattle gate/policy bridges async on runtime paths (B18) |
| Docs/repo presentation | README rewritten with definitions, diagrams and 4 committed screenshots (B02); ARCHITECTURE records zero fleet -> ide imports and 3 ide -> fleet imports after B21 Option 2; stale Rattle/paging/split status and B18 async bridge wording corrected in B19; vault requirement, setting/env names, default and failure behavior documented in README/INSTALL (B06); fx binary/login responsibility and optional local real-fx smoke documented in README/INSTALL/AGENTS (B07); solo-run limits and the 3 inbound ACP methods with unknown-update notice documented in README/GLOSSARY (B22); docs link check 0 broken; B20 expanded PR template, added issue forms/config and CONTRIBUTING section; wiki confirmed off; custom social preview still needs owner upload |
| CI | Green, Playwright cache added; Rattle parity skipped without local binaries |

B39 replay-linked proof ledger (2026-12-21, feature PR #110 merged as `48195d9e57bdb6419db6d34a4343cbb640d5b630`, feature commit `bcb2765`): receipts, proofs and B38 contract verdicts now carry `evidenceEventIds` (IDs only, no payload copies), and deep links open the exact diff, check output, approval or baseline in the existing replay transcript, read-only. The Rattle gate verifies every referenced event resolves in the same session and turn; missing, foreign, unbound or malformed IDs return `INCONCLUSIVE` naming the ID and reason. Legacy records without the field render unchanged with the link area absent. Chosen option: reuse existing event `seq` and existing session replay transcript/event log with one read-only focus path, no separate ledger file, endpoint or log format. Auto-mode fs writes without a tool card now emit an existing-format `tool.update` event so every new edit has a resolvable ID. `core/rattle/src/main.rt` remains the documented single-file Rattle core exception. Checks: 307/307 unit tests (45 files, 0 skipped) with proved binaries, typecheck, build, roles, e2e 74 checks, seeded render-check PASSED on free port 42183, design baseline 2, web audit 0, core:prove 15/15 parity (gate binary `9dcaac8c…`, theorem `8b91edbe…`), `git diff --check` clean; all done-test revert proofs failed then restored green; PR #110 CI green. B40 risk-tiered autonomy remains queued and not started; live daemon on :4780 still v0.1.1.
