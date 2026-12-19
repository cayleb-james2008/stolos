# Rattle core (Fleet gate)

This folder holds the only runtime code currently written in Rattle: the proof-gate
classifier at `src/main.rt`. The wider backend migration plan is
[`docs/rattle-backend-plan.md`](../../docs/rattle-backend-plan.md), with the decision record in
[ADR 0009](../../docs/adr/0009-rattle-backend-and-fleet-engine.md).

## Contract (v1)

- Input: path to a receipt file as `argv[1]` (`fleet-gate-receipt v1`, see
  [`README.md`](../../README.md#gate-receipt-format-v1)).
- Output: verdict word on stdout line 1 (`VERIFIED`, `NEEDS_CHECK`, `FAILED`, `NO_CHANGES`) and
  a one-line summary on line 2. Exit 0 for a decision; non-zero for a missing/unreadable file.
- Reference contract: `server/src/gate.ts` is the executable reference (`classifyTS`).
  `core/rattle/src/main.rt` must agree with it. `server/test/gate-core.test.ts` holds both to the
  same verdict table and is the parity gate for any change to `main.rt`.
- Caller: `evaluateReceipt()` in `server/src/gate.ts` writes a temporary receipt file, runs
  `core/build/fleet-gate`, and labels the result `source: "rattle"` with the binary hash only
  when the binary actually ran and returned a valid verdict. Otherwise it falls back to the
  TypeScript mirror and labels the result `source: "ts"` (shown as mirror in the UI).

## Build and trust

- `npm run core:build` (`scripts/build-rattle-core.sh`) rebuilds the **unproved** CLI binary with
  the bootstrapped compiler and library artifacts bundled in git-ignored `core/rattle-build/`.
  Label that output "Rattle-built core", never proved.
- `npm run core:prove` (`scripts/build-rattle-core-proved.sh`) builds through Rattle's Bazel
  proof rules (`rattle_binary`, `@rattle//library/std`) using a local Rattle checkout +
  bootstrapped compiler/AnTT + Bazel 9. It checks parity before installing
  `core/build/fleet-gate` and writes `core/build/fleet-gate.theorem`; the previous binary is kept
  as `fleet-gate.prev`.
- What the theorem covers: Rattle's MIR proof verdict for the gate program and the
  logic/stdlib/backend theorem chain. Rattle's README leaves the self-hosted compiler, the AnTT
  checker implementation and explicitly unproved stdlib modules trusted. Parity with the
  TypeScript mirror is tested, not formally proved.
- `core/build/` and `core/rattle-build/` are git-ignored local artifacts. CI does not have the
  binary; the parity test skips honestly there when it is absent, and CI never claims `rattle`.
- Upstream facts (checked 2026-12-19): Rattle is Apache-2.0, a research preview published
  2026-12-17, not maintained, not accepting contributions, not security audited; it targets
  x86-64 Linux only and is built from source with Bazel (roughly 4-6 hours on 12 cores / 32 GiB).

## Adding another Rattle module

Do not add a second `.rt` binary until the new module meets all of these:

1. The decision is pure or has a narrow, bounded file/line contract (no network, concurrency,
   process supervision or long-lived mutable state).
2. `docs/rattle-backend-plan.md` names the module, its interface version and its TS mirror.
3. A parity table in `server/test/` fails on any disagreement, and the runtime falls back to the
   TS mirror with an honest source label when the binary is missing or invalid.
4. A proved or explicitly unproved build path is documented, and no unproved build is presented
   as Bazel-proved.
5. The daemon boundary validates input bounds, timeouts and errors; no secret data is passed on
   argv or written to world-readable temp files.
