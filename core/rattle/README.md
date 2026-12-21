# Rattle core (Fleet gate and policy)

This folder holds the runtime code written in Rattle: the proof-gate classifier at
`src/main.rt` (`fleet-gate`) and the permission policy kernel at `policy/policy.rt`
(`fleet-policy`). The wider backend migration plan is
[`docs/rattle-backend-plan.md`](../../docs/rattle-backend-plan.md), with the decision record in
[ADR 0009](../../docs/adr/0009-rattle-backend-and-fleet-engine.md).

## Contract (v1)

- Input: path to a receipt file as `argv[1]` (`fleet-gate-receipt v1`, see
  [architecture.md](../../docs/architecture.md#gate-receipt-format-v1)).
- Output: verdict word on stdout line 1 (`VERIFIED`, `NEEDS_CHECK`, `FAILED`, `NO_CHANGES`) and
  a one-line summary on line 2. Exit 0 for a decision; non-zero for a missing/unreadable file.
- Reference contract: `server/src/gate.ts` is the executable reference (`classifyTS`).
  `core/rattle/src/main.rt` must agree with it. `server/test/gate-core.test.ts` holds both to the
  same verdict table and is the parity gate for any change to `main.rt`.
- Caller: runtime uses `evaluateReceiptAsync()` in `server/src/gate.ts`, which writes a private
  0700/0600 temporary receipt file removed in `finally`, runs `core/build/fleet-gate` through
  async spawn (`server/src/kernel-spawn.ts`, 8 s timeout, 1 MB stdout cap), and labels the
  result `source: "rattle"` with the binary hash only when the binary actually ran and returned
  a valid verdict. Otherwise it falls back to the TypeScript mirror and labels the result
  `source: "ts"` (shown as mirror in the UI). Synchronous `evaluateReceipt()` remains only for
  the parity/unit tests (B18).

## Contract: fleet-policy (v1/v2)

- Input: path to a request file as `argv[1]`, tab-separated canonical lines. `fleet-policy v1`
  has `option<TAB>optionId<TAB>kind<TAB>name` lines, then `choice<TAB>optionId` or `none`.
  `fleet-policy v2` adds `action<TAB>kind<TAB>name<TAB>inside|outside|none` and `target<TAB>path or shell command` before the options.
- Output: four lines on stdout: `allow` or `deny`, `always` or `once`, door class
  `reversible`, `read-only` or `one-way`, and one plain reason line (`read-only: <rule>` for the
  allowlist). Exit 0 for a decision; exit 2 for a malformed request; non-zero for a
  missing/unreadable file. A legacy v1 request has no action and is classified `one-way`; an
  unclassified or unknown action is also `one-way`.
- Door classes: workspace edits, moves, deletes with a snapshot and known check commands are
  `reversible`. Allowlisted read-only shell probes are `read-only`; the exact list and grammar
  live in `server/src/read-only.ts` (mirrored in `policy/policy.rt`). Deletes outside the
  workspace, force-push, push, publish/deploy, external messages or network fetch, credential
  paths, destructive migrations, `rm`, unsafe shell operators or write/exec flags (`--output`,
  `--pre`, `--exec`, `--eval`, `--require`, `--loader`, `--import`, `--inspect`, `-o`),
  read-only tools, and any unknown shell command or flag are `one-way`. Only an explicit
  allowlist of known checks is reversible and only an explicit allowlist of exact shell shapes
  is read-only; everything else is conservative `one-way`, and control characters in a shell
  target are treated as unsafe.
- Reference contract: `permissionDecision()` in `server/src/tools.ts` and `classifyDoorTS()` in
  `server/src/door.ts` are the executable references; `classifyPermissionTS()` in
  `server/src/policy.ts` is their mirror. `server/test/policy-core.test.ts` holds both kernels to
  the same permission and door tables plus fallback cases.
- Caller: runtime uses `evaluatePermissionAsync()` in `server/src/policy.ts`, which writes a
  private 0700/0600 temporary request file removed in `finally`, runs `core/build/fleet-policy`
  through async spawn (`server/src/kernel-spawn.ts`, 5 s timeout, 1 MB stdout cap), and labels
  the result `source: "rattle"` with the binary hash only when the binary ran and returned a
  valid decision. Fields that cannot be encoded losslessly or a missing/invalid binary or
  timeout fall back to the TS mirror labelled `source: "ts"`. Synchronous
  `evaluatePermission()` remains only for the parity/unit tests (B18). `/api/health` reports
  `policy` path/existence/hash beside `core`.
- Scope: permission option decisions and door classification; hidden/secret path rules and other
  tool classification wait for later slices. The runtime treats a kernel denial or one-way class
  as a request for an individual prompt (fail closed), and falls back to the TS mirror when the
  binary is missing or input cannot be encoded losslessly.

## Build and trust

- `npm run core:build` (`scripts/build-rattle-core.sh`) rebuilds the **unproved** CLI binaries
  (`core/build/fleet-gate`, `core/build/fleet-policy`) with the bootstrapped compiler and library
  artifacts bundled in git-ignored `core/rattle-build/`. Label that output "Rattle-built core",
  never proved.
- `npm run core:prove` (`scripts/build-rattle-core-proved.sh`) builds both targets through Rattle's
  Bazel proof rules (`rattle_binary`, `@rattle//library/std`) using a local Rattle checkout +
  bootstrapped compiler/AnTT + Bazel 9. It checks parity of both candidates with the TS mirrors
  before installing `core/build/fleet-gate` + `core/build/fleet-policy` and writing their
  `.theorem` artifacts; previous binaries are kept as `.prev`.
- What the theorem covers: Rattle's MIR proof verdict for the gate and policy programs and the
  logic/stdlib/backend theorem chain. Rattle's README leaves the self-hosted compiler, the AnTT
  checker implementation and explicitly unproved stdlib modules trusted. Parity with the
  TypeScript mirror is tested, not formally proved.
- `core/build/` and `core/rattle-build/` are git-ignored local artifacts. CI does not have the
  binaries; the parity tests skip honestly there when they are absent, and CI never claims `rattle`.
- Upstream facts (checked 2026-12-19): Rattle is Apache-2.0, a research preview published
  2026-12-17, not maintained, not accepting contributions, not security audited; it targets
  x86-64 Linux only and is built from source with Bazel (roughly 4-6 hours on 12 cores / 32 GiB).

## Adding another Rattle module

Do not add another `.rt` binary until the new module meets all of these:

1. The decision is pure or has a narrow, bounded file/line contract (no network, concurrency,
   process supervision or long-lived mutable state).
2. `docs/rattle-backend-plan.md` names the module, its interface version and its TS mirror.
3. A parity table in `server/test/` fails on any disagreement, and the runtime falls back to the
   TS mirror with an honest source label when the binary is missing or invalid.
4. A proved or explicitly unproved build path is documented, and no unproved build is presented
   as Bazel-proved.
5. The daemon boundary validates input bounds, timeouts and errors; no secret data is passed on
   argv or written to world-readable temp files.
