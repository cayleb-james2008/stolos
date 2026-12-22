# ADR 0009 — Rattle backend boundaries and the Fleet engine target

- Date: 2026-12-19
- Status: Partly superseded by 0013: one small core replaces the gate and policy kernels and the planned backend move; Rattle with a TypeScript mirror stays

## Context

The owner's direction for Stolos: it is the IDE for the Fleet engine. The front end stays
TypeScript + React. The long-term back end should be Rattle (`.rt`) where sound. Fleet is the
proactive coordination method: a `/fleet` prompt should select and coordinate dynamic agents,
choose the best skills for the field, account for the owner's tastes, and fold in Matt Pocock's
software-factory ideas to deliver more than asked with minimal user work.

Rattle facts checked 2026-12-19: Apache-2.0, published 2026-12-17 as a single-commit research
preview; not maintained, not accepting contributions, not security audited; Rust-like `.rt` with
`requires`/`ensures` contracts proved in AnTT down to x86-64 Linux machine code; x86-64 Linux
only; no package manager or prebuilt binaries; built from source with Bazel (roughly 4-6 hours
on 12 cores / 32 GiB).

Today the proof gate and the first policy slice are in Rattle: `core/rattle/src/main.rt`
(178 lines) reads a receipt file and prints the verdict/summary; `core/rattle/policy/policy.rt`
(236 lines) decides permission options from a canonical request file; `server/src/gate.ts` and
`server/src/policy.ts` run the binaries through async spawn (`server/src/kernel-spawn.ts`, 5 s
policy / 8 s gate timeouts; synchronous evaluators remain only for parity/unit tests), label
valid results `source: "rattle"` with their hashes and otherwise fall back to the TS mirrors
(`source: "ts"`); `server/test/gate-core.test.ts`, `server/test/policy-core.test.ts` and
`server/test/bridge-async.test.ts` cover parity, fallback and non-blocking runtime behavior; CI
has no Rattle binaries and never claims `rattle`. The rest of the backend (HTTP/SSE daemon, ACP client, engine, store, snapshots,
search, other policy helpers) is TypeScript. Rattle remains a research preview, not production
ready.

## Decision

- Adopt the phased Rattle backend plan in
  [`docs/rattle-backend-plan.md`](../rattle-backend-plan.md).
- Keep the TypeScript loopback daemon as the only front-end boundary (HTTP JSON + SSE). React
  never runs `.rt` binaries directly. New Rattle modules are invoked by the daemon through
  versioned, bounded contracts with a TypeScript mirror, parity tests and fallback; `rattle` is
  shown only when the binary ran and returned a valid result.
- **Adopt now:** the Bazel-proved gate and, added 2026-12-20, the first `fleet-policy` v1 slice
  (permission option decisions, `core/rattle/policy/policy.rt`) are the Rattle-owned runtime
  decisions. Document both source contracts and trust limits in `core/rattle/README.md`. Other
  policy rules, receipt/recovery and coordinator modules wait for later slices.
- **Migration order:** (1) pure policy kernel (`fleet-policy`: lexical secret/hidden path rules,
  tool/check classification, permission decision, image bounds) after protocol/worker design and
  parity corpus; (2) pure receipt/recovery/compaction kernel (`fleet-receipt`); (3) Fleet
  `/fleet` coordinator planning kernel (`fleet-coordinator`) in shadow mode then opt-in, with
  actual agent execution still in the TS/fx boundary; (4) re-evaluate daemon I/O only if Rattle
  gains the needed runtime support, maintainership/security footing and release path.
- **Training rule:** any future Rattle module needs a plan/ADR update, a bounded interface, a
  TS mirror parity table, honest fallback labels, and a proved or explicitly unproved build path.
  No unproved CLI build may be presented as Bazel-proved.
- **Product target for `/fleet`:** the Rattle coordinator owns deterministic planning/taste/
  skill/agent selection and proved invariants (allow-listed skills, budget cap, every workstream
  has a proof check, unique agents, merge order). The TypeScript daemon owns manifests, ACP
  process orchestration, worktrees, permissions, cancellation and proof collection.

## Consequences

- The repo stays runnable on any machine with Node 26 and no Rattle toolchain; CI stays green
  and tests the mirror/fallback; the proved gate and `fleet-policy` v1 are used first where
  present on the author's machine, with the TS mirrors as fallback otherwise.
- Backend expansion in Rattle is planned and reviewable rather than ad hoc, and the trust story
  remains honest: proved kernel verdicts/decisions vs trusted compiler/checker/stdlib vs tested parity.
- Backend pieces that need networking, streaming, process supervision, atomic storage or
  portability wait. Rattle is a research preview with no maintenance/security audit and a
  long x86-64-only proof build; putting fragile or security-sensitive I/O there now would lower
  reliability.
- Shipping future Rattle modules to other users requires a release-artifact policy (prebuilt
  binaries + theorem + hashes + source commit, or local build) and owner acceptance of the
  platform limit. Until then, Rattle remains an optional verified kernel with TS fallback.
- Open owner decisions are listed in section 10 of the plan (platform support, release
  artifacts, binary shape, `/fleet` first scope, and whether to fork/vendor Rattle if upstream
  stays unmaintained).
