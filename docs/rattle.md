# Rattle backend

Two pure backend decisions are written in [Rattle](https://github.com/anthropics/rattle): the
proof gate (`core/rattle/src/main.rt`, binary `fleet-gate`) and the permission policy kernel
(`core/rattle/policy/policy.rt`, binary `fleet-policy`). The wider migration plan is
[Rattle backend plan](rattle-backend-plan.md), with decision records in
[ADR 0005](adr/0005-attachments-search-undo-and-proved-core.md) and
[ADR 0009](adr/0009-rattle-backend-and-fleet-engine.md). The source contracts and trust notes
live in [core/rattle/README.md](../core/rattle/README.md).

## Rattle kernels

The gate and the permission policy kernel are optional. `npm run core:prove` builds both
through Rattle's Bazel proof rules into local, git-ignored binaries at
`core/build/fleet-gate` and `core/build/fleet-policy`. Runtime calls run asynchronously
(`server/src/kernel-spawn.ts`) with 5 s policy / 8 s gate timeouts, so a slow kernel cannot
block HTTP or SSE.

The TypeScript mirrors (`server/src/gate.ts`, `server/src/policy.ts`) are the executable
references and the fallback. If a Rattle binary is missing or returns an invalid result, the
mirror decides and the result is labelled `ts` (shown as *mirror*). A result is labelled
`rattle` only when the binary actually ran. Parity tests (`server/test/gate-core.test.ts`,
`server/test/evidence-gate.test.ts`, `server/test/policy-core.test.ts`) check that both agree.
Runtime uses `evaluateReceiptAsync()` / `evaluatePermissionAsync()`, while synchronous helpers
remain only for parity and unit tests.

## What is verified and what is not

- **Verified by machine (local build):** the Rattle gate kernel and the permission policy
  kernel have proofs produced by `npm run core:prove`. The theorem covers the MIR proof of the
  two programs plus Rattle's logic, stdlib and backend chain. Parity against the TypeScript
  mirrors is tested, not proved.
- **Trusted, not covered by the proof:** Rattle's self-hosted compiler, its AnTT checker and
  the stdlib modules Rattle marks unproved. The proof says the kernels classify inputs as
  specified; it does not prove that your check command is a good test or that the agent's edit
  is correct.
- **In CI:** the Rattle binaries are not present, so CI runs the TypeScript mirrors, labels
  results `ts`, and skips the two binary parity tests. CI uses the fake `fx` engine; real `fx`
  turns are not tested in CI.
- **Not shipped:** the proved binaries are local artifacts and are not committed or released. A
  fresh clone uses the mirrors.

## Status

Rattle is a research preview. It is not production ready, is not maintained or security
audited, and its proved kernels target x86-64 Linux. Moving more backend logic into Rattle is
planned, not done. See [Rattle backend plan](rattle-backend-plan.md) and
[Roadmap and limits](roadmap.md).

## Receipt format

The gate reads the `fleet-gate-receipt v1` format. The full format and field rules are in
[Architecture: gate receipt format](architecture.md#gate-receipt-format-v1).
