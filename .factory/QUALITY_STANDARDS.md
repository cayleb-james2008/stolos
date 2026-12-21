# Quality standards

These rules come from `CODING_STANDARDS.md`, `CONTRIBUTING.md`, `AGENTS.md`, `web/JOB.md`,
`web/ROLE-COVERAGE.md` and the ADRs. They are not negotiable to make a check pass.

## Check gate (every change)

Run on the branch or worktree, record exact counts, and confirm on the merged tree when asked:

1. `npm test` — node:test (307 tests after B39 (+7 B39 tests); 300 after B38 (+23 B38 tests); 277 after B37 (+10 B37 tests); 267 after B21 Option 2; +2 B21 Option 2 tests, 265 after B22, 262 after B07, 258 after B06, 251 after B04b/B36, 249 after B34, 245 after B33, 241 after B30, 233 after B29, 227 after B28, 226 after B27, 222 after B26, 218 after B25, 215 after B21 slice 3, 214 after B21 slice 2, 212 after B18, 211 after B16/B24, 202 after B15, 193 after B14, 188 after B13,
   180 after B12, 177 after B11, 176 after B10, 172 after B09, 171 after B08, 169 after B05,
   168 at v0.3.0; Rattle parity skips honestly without local binaries; with proved binaries
   307/307 pass, 307 pass + 0 skipped in CI after B39; 300/300 pass, 297 pass + 3 skipped in CI after B38).
2. `npm run typecheck` — web + server strict TypeScript.
3. `npm run build` — Vite build to `web/dist`.
4. `npm run roles` — role coverage and dead-file gate (`web/scripts/role-coverage.mjs`).
5. `npm run e2e` — full browser path against an isolated fake-fx daemon (74 checks after B39 (+6 replay-link checks); 68 after B38 (+4 done-contract checks); 64 after B37 (+2 Lesson inbox checks); 62 after B21 Option 2:
   proof sheet check strengthened with Checks/Edits/Raw receipt and Escape close while keeping count 62;
   61 after B07 plus the rendered right-rail solo-copy/no-delegate check; 60 after B06 plus the rendered start-page fx responsibility/healthy-no-warning check; 59 after
   B04b plus the Settings vault path control/default check; 57 after B35 plus 2
   Settings theme/permission-copy/persistence checks; 54 after B32 plus 3 real-UI
   folder-picker/steer/Stop checks; 48 after B31 plus 6 modal-focus/sheet-scroll checks; 43 after
   B16 plus 5 phone composer checks; 38 at v0.3.0).
6. Isolated seeded render-check on a free port (fake fx, `/compact`, `FLEET_IDE_BASE`) — first
   fold, spacing, contrast, controls, 4 renders + 2 reduced-motion runs.
7. When `.rt`, gate/policy mirrors or receipts change: `npm run core:prove` and both parity
   tables (`server/test/gate-core.test.ts`, `server/test/policy-core.test.ts`).
8. `npm --prefix web audit` — expected 0 vulnerabilities.

CI runs tests, typecheck, build, roles, gitleaks and e2e + isolated render-check with pinned
actions; CI has no Rattle binaries and never claims `rattle`.

B39 gate (2026-12-21, PR #110 merged as `48195d9e57bdb6419db6d34a4343cbb640d5b630`, feature commit `bcb2765`): 307/307 unit tests with proved binaries (45 files; 0 skipped), typecheck, build, roles, e2e 74 checks, seeded render-check PASSED on free port 42183, design check baseline 2, web audit 0, `npm run core:prove` passed (15/15 parity; gate binary `9dcaac8c…`, theorem `8b91edbe…`; policy `cfdb2eed…`/`da08432e…`), `git diff --check` clean; all four done-test revert proof groups failed as expected and restored green (missing evidence IDs/collector, ReplayLink hidden, gate validation bypassed, legacy link area shown, foreign-session accepted); independent reviewer safe-to-merge after must-fixes; PR #110 CI run `50720907847` green. `core/rattle/src/main.rt` remains the existing single-file Rattle core exception (build contract compiles one `.rt` file; documented in `docs/rattle-backend-plan.md`).

B38 gate (2026-12-21, PR #108 merged as `8d7b154fb460fd1d6ad2b1990fa13707416d46c0`, commit `d77859c`): 300/300 unit tests with proved binaries (43 files; 297 pass + 3 skipped in CI), typecheck, build, roles, e2e 68 checks, seeded render-check PASSED on free port 32833, design check baseline 2, web audit 0, `npm run core:prove` passed (gate binary `46c46d82…`, theorem `532dbf13…`), `git diff --check` clean; all five revert proof groups (bad patch, missing baseline, pure question, both-side parity, no-op eval) failed as expected and restored green; independent reviewer safe-to-merge after must-fixes; PR #108 CI run `50708505529` green; overhead on 6-task seeded set ~0.01 ms added engine work/turn vs ~16-23 ms typical edit turn (0.05%, below 20%), ~118.3 tokens/turn estimate.

B37 gate (2026-12-20, PR #106 merged as `fc91016eefe8aaac03c562e961ef199627e8bcee`, commits `818114e` and `8fd794e`): 277/277 unit tests with proved binaries (40 files; 275 pass + 2 skipped in CI), typecheck, build, roles, e2e 64 checks, seeded render-check PASSED on free port 38619 and on free port 48327 with an absent default vault (CI-caught fix: missing default vault shows an empty inbox), design check baseline 2, web audit 0, markdown links 39 files/40 local links/0 broken, `git diff --check` clean; all six revert proof groups failed as expected and restored green; independent reviewer approved after must-fixes; PR #106 CI run `50699322176` green and main CI green on `fc91016`.

v0.4.0 release gate (2026-12-20, committed head `16295cf`, merged as `424467a`): 267/267 unit
tests with proved binaries (39 files; 265 pass + 2 skipped in CI), typecheck, build, roles, e2e
62 checks, seeded render-check PASSED on free port 44151, design check baseline 2, web audit 0,
markdown links 39 files/40 local links/0 broken, `git diff --check` clean; main CI green on
`424467a`; tag `v0.4.0` on `424467a` with release notes matching CHANGELOG plus Upgrade and
`267 tests, e2e 62, render-check pass`.

## Test safety

- Never call `assert.deepEqual` or `assert.deepStrictEqual` on a `Buffer` or on a large object
  that holds Buffers. Node formats Buffer diffs quadratically: a 3 MB mismatch can exhaust host
  RAM (seen during the B30 mutation proof). Check the length first, then compare with
  `Buffer.equals` or a SHA-256 hash.
- Mutation-proof scripts restore every edited file in `try/finally` and on `SIGTERM`. Never
  mutate a multi-MB file that a failing assertion might print; use a small file or a fixed-size
  assertion instead.

## Review

- Independent read-only review before each merge. Reviewer gives file:line evidence and a clear
  safe-to-merge or must-fix verdict. Fix real findings and re-check; do not merge with unresolved
  must-fix findings.
- One implementer at a time. Keep PRs small and bounded; one item from the backlog.
- Never relax a test, assertion, guard, contrast token or threshold. Fix the cause.

## Honesty

- Use the honest source labels: `rattle` only when the binary actually ran and returned a valid
  result; otherwise `ts` / mirror. Rattle is a research preview, not production ready, x86-64
  Linux only, not maintained or security audited. State what the theorem does not cover
  (compiler, AnTT checker, unproved stdlib) and that parity is tested, not proved.
- README, docs, UI copy and check results must match reality today. Say what you could not run.
- Known flake: the background-toast e2e click can detach under load (`web/scripts/e2e.mjs:440-442`,
  Sonner auto-dismiss without explicit duration in `AppScreen.tsx:300-311`). Rerun a failed job
  once only when the failure is that exact detach; otherwise fix the cause.

## UI and accessibility

- Kairos look unchanged unless the owner asks: flat surfaces, `--scrim` overlays, no blur/glass,
  tokens only (`web/src/tokens.css`), motion from `web/src/motion.ts`, no bounce, reduced motion
  respected, text ≥12 px, body contrast ≥4.5:1, focus-visible outlines, 1440x900 and 390x844
  first-fold questions from `web/JOB.md`. The accepted direction and tokens are in
  `docs/DESIGN.md` (ADR 0011); review tooling is in ADR 0012.
- **Design duty for every UI change:** critique the changed screen at 390x844 and 1440x900 in
  both light (Day Press) and dark (Night Press); confirm hover, press and focus states are
  present; confirm contrast is unchanged against the recorded values in `docs/DESIGN.md`;
  keep render-check green; and add no new primitive or component library (or CSS framework)
  without an owner decision. `npm run design:check` is a dev-only Impeccable report: record the
  baseline in `docs/DESIGN.md`, let it only go down, and do not make it a required merge gate
  yet. If the detector cannot run offline, follow the written checklist in `docs/DESIGN.md`.
- Real screenshots must be sanitized (no home directory listings or private folders).

## Security and reliability

- Loopback only; Host/Origin + JSON content-type guards; `resolveWithin`/`expandHome` for paths;
  secret files/directories refused; no credentials anywhere; no secrets on argv; user-only temp
  files; bounded request bodies and search/paging budgets; atomic writes; honest recovery of
  unfinished tools/turns/permissions.

## Documentation

- Any change that makes README, GLOSSARY, AGENTS, CODING_STANDARDS, plan/ADR, module map or test
  count wrong updates it in the same PR. Internal links must resolve. Only one version across
  `package.json`, `web/package.json` + lock, `server/src/version.ts`, `CHANGELOG.md` and tags.
