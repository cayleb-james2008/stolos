# Rattle backend plan

Status: proposed and partially adopted (updated 2026-12-20). Decision record:
[ADR 0009](adr/0009-rattle-backend-and-fleet-engine.md). Current Rattle source contract:
[`core/rattle/README.md`](../core/rattle/README.md).

## 1. Goal

Stolos is the IDE for the Fleet engine. The screen stays TypeScript + React. The long-term back
end target is Rattle (`.rt`), with Fleet as a proactive, self-improving coordinator that turns a
`/fleet` prompt into the best available agent and skill plan and carries it through proof gates.

This plan is deliberately incremental. Moving unverified code into Rattle because Rattle is the
target would weaken the product before it strengthens it. Each phase must be sound on its own,
keep a TypeScript mirror and honest labels, and state plainly what still waits.

## 2. What is in Rattle today

The proof gate and the first policy slice (permission decisions) are written in Rattle.

| Item | Current state |
| --- | --- |
| `core/rattle/src/main.rt` | Reads `argv[1]` receipt file, parses legacy `edit`/`check` lines, optional `contract_request`/`criterion` lines and optional `evidence_ledger v1`/`evidence_event`/`evidence_ref` lines, prints verdict line 1 and summary line 2, exits 0 on a decision. Legacy receipts return `VERIFIED`/`NEEDS_CHECK`/`FAILED`/`NO_CHANGES`; done-contract receipts return `VERIFIED`/`NOT VERIFIED`/`INCONCLUSIVE`; missing/foreign/duplicate/malformed/out-of-range/unbound evidence IDs return `INCONCLUSIVE` naming the ID and reason. Single-file Rattle core exception (build contract compiles one `.rt` file). |
| `core/rattle/policy/policy.rt` | Permission policy kernel (`fleet-policy` v1). Reads `argv[1]` canonical request file (`option`/`choice`/`none` tab-separated lines), prints `allow`/`deny` then `always`/`once`, exits 0 on a decision and 2 on malformed input. |
| `server/src/policy.ts` | TS mirror (`classifyPermissionTS` = `permissionDecision` in `tools.ts`), request serialiser with 64-option/512-char/32 KB bounds, runtime bridge `evaluatePermissionAsync()`, synchronous parity/unit helper `evaluatePermission()`, and `policyInfo()` for `/api/health`. Runtime uses async spawn via `server/src/kernel-spawn.ts` with the 5 s timeout and 1 MB stdout cap (B18), and a private 0700/0600 request file removed in `finally` (B09); falls back labelled `source: "ts"` when the binary is missing/invalid or fields cannot be encoded. Used by `engine-permissions.ts`. |
| `server/test/policy-core.test.ts` | Permission parity table (16 cases) against the built core; skips honestly when absent. Covers fallback labels and unencodable input. |
| `server/src/gate.ts` | Executable reference and TS mirror (`classifyTS`, `formatReceipt`, `parseReceipt`). Runtime uses `evaluateReceiptAsync()` with async spawn via `server/src/kernel-spawn.ts` (8 s timeout, 1 MB stdout cap; B18) and a private 0700/0600 receipt file removed in `finally` (B09); accepts a valid legacy or done-contract verdict and labels it `source: "rattle"` with the core hash, otherwise falls back to the TS mirror with `source: "ts"`. Synchronous `evaluateReceipt()` remains only for the parity/unit tests. |
| `server/src/gate-receipt.ts`, `server/src/evidence.ts` | Receipt formatter/parser for legacy, done-contract and evidence-ledger lines, with single-token escaping; evidence ID collection, event seq attachment and ledger validation. |
| `server/src/done-contract.ts` | Parses the optional done-contract block, captures pre-edit baselines from real checks or artifact hashes and finalizes post-edit evidence for the receipt. |
| `server/test/gate-core.test.ts` | Parity table (7 legacy cases + 11 done-contract cases) against the built core; skips honestly when the binary is absent. `server/test/gate.test.ts` pins the TS reference. `server/test/evidence-gate.test.ts` covers evidence-ledger parity, tampered/missing/foreign/duplicate/malformed/out-of-range/unbound rejection and legacy receipts. `server/test/evidence.test.ts` covers engine evidence IDs, auto-fs evidence, restart/compaction stability and old records. |
| `scripts/build-rattle-core.sh` | Fast **unproved** build (`--unproved`) of `fleet-gate` and `fleet-policy` with the bundled compiler/artifacts in git-ignored `core/rattle-build/`. |
| `scripts/build-rattle-core-proved.sh` | Bazel proof build in git-ignored `core/rattle-proved-build/`; builds `//:fleet_gate` and `//policy:fleet_policy`, verifies parity with both TS mirrors before installing `core/build/fleet-gate` + `fleet-gate.theorem` and `core/build/fleet-policy` + `fleet-policy.theorem` (previous binaries kept as `.prev`). |
| `docs/adr/0001`, `0005`, `0006` and `README.md` | Record the gate's proof scope and trust limits. Rattle's MIR proof covers the gate and policy programs and theorem chain; the self-hosted compiler, AnTT checker implementation and unproved stdlib modules stay trusted. Parity is tested, not proved. |
| CI | Does not have the Rattle toolchain or binary. It runs the TS mirror suites and skips core parity; CI never claims `rattle`. |

What the front end uses today: the React screen calls the TypeScript loopback daemon over HTTP
JSON plus the `/api/events` SSE stream (`server/src/server.ts`). Runtime turn-end gate
evaluation is in `server/src/engine-turn.ts` through awaited `evaluateReceiptAsync()`
(`server/src/engine.ts` is the facade), and permission decisions await
`evaluatePermissionAsync()` via `server/src/engine-permissions.ts`; the verdict, `source`,
`coreHash`/`policyHash` labels travel in events to the UI. No front-end code invokes Rattle
directly.

### Backend surface (inventory)

Line counts in this 2026-12-19 inventory are historical; see `.factory/METRICS.md` for current size.

| Module | Lines | Nature | Rattle fit today |
| --- | ---: | --- | --- |
| `core/rattle/src/main.rt` | 178 | Pure receipt classifier | **Already Rattle (proved)** |
| `core/rattle/policy/policy.rt` | 236 | Pure permission option decision | **Rattle (proved, v1 slice)** |
| `server/src/policy.ts` | 106 | Policy request bounds/bridge/fallback + TS mirror export | Adapter; stays TS |
| `server/src/gate.ts` | 147 | Receipt format/parse/classify + binary bridge | Split: classifier already in Rattle; bridge stays TS |
| `server/src/tools.ts` | 200 | Pure policy/classification helpers (mutating/check-tool rules, exit codes, permission decisions, prompt image validation, capability sanitising) | Permission decision now mirrored by `fleet-policy`; other rules are the next slice |
| `server/src/util.ts` | 129 | Path confinement, secret-path guards, home expansion, hashing | Split: lexical guards are pure; `realpath`/fs stays TS |
| `server/src/diff.ts` | 209 | Line diff, previews from files/tools | Diff algorithm pure; fs reading stays TS |
| `server/src/tool-recovery.ts` | 25 | Pure open-tool failure helpers | Easy pure kernel later; low value alone |
| `server/src/store.ts` | 221 | JSON persistence, event logs, compaction, snapshots | I/O-heavy; pure compaction helper could move later |
| `server/src/engine.ts` | 291 | Turn runtime facade; split modules live in `server/src/engine-*.ts` (17 files, 2,077 lines: state, types, fx, permissions, turn, notifications, sessions, recovery, tool updates, events, lifecycle, connection, writes, runtime, context, request, operations) | Mostly orchestration/I/O; stays TS adapter for now |
| `server/src/server.ts` | 270 | Loopback HTTP, SSE, static files, route guards, API routes | Networking/streaming; stays TS adapter |
| `server/src/routes/projects.ts` | 80 | Project file list/preview and workspace search read routes | HTTP glue; stays TS adapter |
| `server/src/run-search.ts` | 292 | Bounded synchronous search across runs (title + selected events) | Pure text scan; possible later policy/search kernel, stays TS now |
| `server/src/session-paging-http.ts` | 44 | Session replay page query parsing and paging metadata helpers | HTTP glue; stays TS |
| `server/src/store-events.ts` | 271 | Event log append, compaction and seq helpers | I/O-heavy; pure compaction helper could move later |
| `server/src/acp.ts` | 174 | JSON-RPC 2.0 ACP client over child stdio | Process/streaming; stays TS adapter |
| `server/src/search.ts` | 116 | Bounded async workspace file scan | Filesystem walk; stays TS |
| `server/src/fleet.ts` | 83 | Skill discovery, lessons via Python helper | Filesystem/process; stays TS adapter |
| `server/src/method.ts` | 80 | Fleet Method kernel + vault prompt text | Prompt composition can stay TS; Fleet coordinator logic is a later Rattle target |
| `server/src/types.ts`, `main.ts`, `buildPage.ts` | 202 | Shared types, entrypoint, missing-build page | Glue; stays TS |

## 3. Target architecture

```text
React + TypeScript screen (web/)
        │  loopback HTTP JSON + SSE (unchanged protocol)
        ▼
TypeScript daemon adapter (server/)
  ├─ HTTP/SSE, validation, auth/loopback guards
  ├─ ACP/fx child process, process supervision, timers
  ├─ store, snapshots, file/secret OS checks
  ├─ gate bridge ───────────────► fleet-gate       (Rattle, proved; today)
  ├─ policy bridge ─────────────► fleet-policy     (Rattle, proved v1 permission slice shipped; later slices wait)
  ├─ receipt/recovery (future) ─► fleet-receipt    (Rattle phase 2)
  └─ /fleet coordinator bridge ─► fleet-coordinator (Rattle phase 3, shadow → opt-in)
```

Design rules:

1. **The daemon remains the only front-end boundary.** The React app keeps using `/api/*` and
   `/api/events`; it never runs `.rt` binaries itself. Existing routes and event shapes stay
   compatible. New fields such as `policySource` or `coordinatorSource` are additive and must
   only say `rattle` when that binary actually ran and returned a valid result.
2. **Rattle gets pure decisions first.** Contracts, classifiers, planners and reducers are good
   fits. Process supervision, HTTP/SSE, filesystem confinement syscalls, atomic persistence and
   secret handling with OS resolution stay TypeScript until Rattle has proven runtime support
   for them and a practical verified build/release path.
3. **Every Rattle module has a TypeScript mirror and parity gate.** The TS mirror remains the
   executable reference during migration. The Rattle binary is used first only when present,
   within a bounded timeout, and returning a valid response. Any error falls back and is
   labelled `ts`/mirror.
4. **Narrow versioned contracts.** Prefer stdin/stdout JSON Lines with a `protocol` version for
   request/response modules, or a file path argument for large text. Inputs are bounded; no
   secrets on argv; temporary files live in the daemon's data dir with user-only permissions and
   are removed after use. Until a bounded JSON parser is written and proved in Rattle, modules
   with simple values may use a canonical line protocol instead (as the gate does with receipt
   lines).

   *Updated (2026-12-20):* the shipped `fleet-policy` v1 slice does not use JSON Lines yet. It is
   permission-only and reads an `argv[1]` file of canonical tab-separated lines (`fleet-policy
   v1`, `option`, `choice`/`none`). Both runtime bridges use async spawn (`server/src/kernel-spawn.ts`)
   with the 5 s policy / 8 s gate timeouts; JSON Lines remains the target for future modules.
5. **No new unproved default.** `npm run core:build` stays an author-only unproved build. A new
   module cannot be called `proved` unless it came through the Bazel theorem path, and the
   docs/UI must keep the same trust wording as the gate.

## 4. Module and interface boundaries

| Module (target binary) | Owns | Interface (proposed) | TS adapter keeps |
| --- | --- | --- | --- |
| `fleet-gate` (`core/rattle/src/main.rt`) — **now** | Receipt verdict and summary | `argv[1]` receipt path → stdout line 1 verdict, line 2 summary; exit 0 | Receipt formatting, temp file lifecycle, core hash, fallback, gate events |
| `fleet-policy` — phase 1 | Pure lexical rules: secret workspace path classification, hidden/blocked names, tool mutation/execute classification, check-command allow-list classification, permission option decision, prompt image bounds validation | Versioned JSON Lines over stdin/stdout: `{v:1, op:"secret_path"\|"check_tool"\|"permission"\|"image", input}` → `{v:1, ok, decision, reason?}`; or one request per process first, batched/worker if measured | Path expansion, `realpath`/symlink resolution, fs access, permission waiters, HTTP errors, source label and fallback |
| `fleet-receipt` — phase 2 | Canonical receipt formatting/parsing plus pure turn-recovery helpers (`openToolsFromEvents`, `failOpenTool`, compaction merge rules) | File path for receipt text; JSON Lines for event batches | Receipt extension decisions from engine, store append, event emission, compaction fs writes |
| `fleet-coordinator` — phase 3 | `/fleet` planning kernel: choose agents, assign skills, set budgets/quality gates, define merge and proof order, account for owner taste/profile and available capabilities | JSON request `{v:1, goal, constraints, tastes, skills[], agents[], limits}` → plan `{v:1, agents[], assignments[], skillRefs[], checks[], mergeOrder[], budget}` plus refusal on unsatisfiable constraints | Turning the plan into fx ACP turns/subagents, worktrees, concurrency, retries, permissions, telemetry, cancellation, proof collection |
| Daemon/HTTP/SSE/store/ACP — **waits** | Transport, persistence, process and filesystem I/O | Existing REST/SSE stays | Everything until Rattle proves networking/async/process supervision and shipping path |

*Implemented (2026-12-20):* only the permission-decision slice shipped so far. `fleet-policy v1`
uses the `argv[1]` canonical tab/line file protocol (not JSON Lines/stdin), with the 5 s timeout,
async runtime bridge and honest `source`/`policyHash` labels. The other ops, JSON Lines/worker
shape and the rest of the row remain proposed future work.

### Contract invariants worth proving in Rattle

Examples for the planned modules: no receipt verdict other than the four legal words; a check
counts only after the latest edit; a denied/unknown permission option can never allow; hidden
and secret relative paths are rejected regardless of case/separator variants; a coordinator plan
never selects a skill outside the allow-list, never exceeds the budget cap, gives every
workstream at least one check, and uses unique agent ids. These `requires`/`ensures` properties
are why pure kernels belong in Rattle; they are not claims about the unverified TypeScript
adapter around them.

## 5. Fleet `/fleet` coordinator target

Fleet is the product's proactive coordination method: a `/fleet` prompt should select and
coordinate dynamic agents, pick the best skills for the field, respect the owner's tastes and
combine Matt Pocock's software-factory ideas so the user gets more than asked with minimal work.

Planned split:

- **Rattle (`fleet-coordinator`)**: deterministic planning and policy kernel. Inputs: goal,
  constraints, owner taste/profile summary, available skill manifest (names/descriptions/tags),
  available agent capabilities, cost/time budget and required proof gates. Outputs: a typed plan
  with agents/roles, skill assignments, workstreams, dependencies, proof checks and merge order.
  Proved invariants as above. This can be tested without a model.
- **TypeScript daemon**: reads the manifest (skills from `~/.agents/skills`, vault lessons/tastes,
  configured agents), invokes the coordinator (rattle-first, TS mirror fallback), then executes
  the plan through fx ACP: fresh sessions/subagents, worktrees, permission cards, steering,
  cancellation, evidence collection and final receipt/proof. Unknown skills or unavailable agents
  are reported truthfully; no silent fallback that pretends an agent ran.
- **Front end**: keeps the same composer and transcript. `/fleet` is a composer command or prompt
  prefix that enables coordinator mode; the plan, active agents and proof remain visible through
  normal Fleet events.

Why this waits: there is no dynamic-agent orchestration schema in the repo yet, and the actual
spawning/parallelism lives in the engine and fx. Building the kernel before the manifest/plan
contract exists would be speculation. Phase 3 starts in shadow mode: compute a plan for real
prompts, compare it with the current single-agent/Method path, record metrics (cost, turns,
checks, user edits), and only then let the owner opt in.

## 6. Migration phases and exit criteria

### Phase 0 — Adopt the boundary (done)

- Kept `fleet-gate` as the Rattle runtime piece and proved artifact for that cycle.
- Published this plan, ADR 0009 and `core/rattle/README.md`; linked them from README/AGENTS/CODING_STANDARDS.
- No new `.rt` binary and no backend behavior moved in that cycle. No TS backend code changes.
- Exit met: docs reviewed; `gate-core.test.ts` parity passes where the binary exists and skips
  honestly in CI; no source labels changed. Phase 1 later added `fleet-policy` (2026-12-20).

### Phase 1 — `fleet-policy` pure kernel (v1 permission slice adopted 2026-12-20)

Adopted slice: permission option decisions in `core/rattle/policy/policy.rt` with the canonical line
protocol, TS mirror, parity table, fallback label and `/api/health` `policy` info; proved through
`npm run core:prove` together with the gate. Remaining Phase 1 items (secret-path,
check-tool classification, image bounds; measured worker/overhead tuning) wait for later slices.

*Implemented (2026-12-20, v1 slice):* `fleet-policy v1` is permission-only, reads the canonical
tab/line request file given as `argv[1]`, and is attempted whenever the binary is present and
executable (setting `FLEET_IDE_RATTLE_POLICY` overrides the binary path; it is not an opt-in
switch). Valid output is labelled `source: "rattle"` with `policyHash`; missing/invalid output or
timeout falls back to the TS mirror labelled `source: "ts"`. The runtime bridge is async
(`server/src/kernel-spawn.ts`, 5 s timeout); `/api/health` reports policy path/existence/hash and
`server/test/policy-core.test.ts` plus `policy-events.test.ts` cover parity and labels. The
numbered steps below are the original plan; items not covered above still wait.

1. Choose a small bounded slice of `server/src/tools.ts` + lexical `server/src/util.ts` rules
   (secret-path classification, permission decision, check-tool classification).
2. Define the JSON-lines or line protocol and a TS mirror with a shared parity table (start
   with at least every existing unit-test table case plus malformed/bounds cases).
3. Measure per-call overhead and decide process-per-call vs a supervised worker. Keep calls off
   the per-token hot path.
4. Roll out behind an opt-in environment flag; fall back on timeout, crash or invalid output.
5. Exit: parity tests pass with the proved candidate binary; fallback/label tests pass; measured
   overhead and memory are reported; no secret data reaches argv or broad temp files; docs/health
   expose the binary hash and source label; a proved build instruction exists.

### Phase 2 — `fleet-receipt` and recovery/compaction helpers

- Move receipt formatting/parsing plus pure recovery/compaction rules after the protocol and
  worker pattern from phase 1 are proven. Exit: identical event logs and receipt bytes for the
  parity corpus; compaction keeps final state and `seq`; restart recovery parity.

### Phase 3 — `fleet-coordinator` (Fleet `/fleet`)

- Define the input/output schemas and TS mirror; add owner taste/profile and skill/agent manifest
  input bounds; add versioned contract invariants.
- Build the Rattle planner in shadow mode, compare against the current path on recorded prompts,
  then opt in. Exit: proved candidate parity, shadow evaluation report, opt-in switch, rollback
  with honest source label, cancellation and partial-failure tests through the daemon.

### Phase 4 — Evaluate the daemon core (waits)

HTTP/SSE, ACP child process, timers, async fs and atomic store stay TypeScript unless Rattle
adds the required runtime support and a shipping path. Re-evaluate only when all of these hold:
upstream has a maintained/audited state or the project owns a pinned fork; x86-64 Linux is an
accepted distribution limit (or other targets exist); a reproducible prebuilt or cached build
fits CI and release; a proof story exists for new stdlib/network/process code; and a fallback
still exists for machines without the binary.

## 7. Front end ↔ verified backend protocol

- **Unchanged now**: React uses the loopback daemon's HTTP JSON + SSE. No CORS relaxation, no
  remote assets, no direct binary execution from the browser.
- **Future modules**: daemon exposes the same API shapes. Additive `*Source`/health fields report
  `rattle` vs `ts`/mirror and binary hashes, mirroring the gate's existing `source` field. The UI
  must keep showing mirror when fallback happened.
- **Errors**: non-zero exit, timeout, malformed output, wrong protocol version or missing binary
  all fail closed to the TS mirror (or reject the request if the mirror is also affected), never
  silently to an allow decision. Policy failures default to deny/ask.
- **Bounds**: requests are size-limited; no user secrets or arbitrary workspace contents are
  passed unless the operation requires them; temp files are per-request, user-only and cleaned.

## 8. Build, CI, release and portability cost

Current constraints (checked 2026-12-19): Rattle is Apache-2.0, published 2026-12-17 as a single
commit research preview; it is not maintained, not accepting contributions and not security
audited. It targets x86-64 Linux only, has no package manager and no prebuilt binaries, and
builds from source with Bazel (roughly 4-6 hours on 12 cores / 32 GiB RAM). The repo already
bundles the bootstrapped compiler/stdlib (112 MB compiler plus libs, git-ignored) on this
machine and installs a Bazel-proved 170 KB gate plus ~3 MB theorem artifact locally.

Consequences:

- **Local/author build**: `core:prove` needs Rattle upstream source + bootstrapped compiler/AnTT
  + Bazel 9 and does a clean proof build each run (`core/rattle-proved-build/` is recreated).
  Adding modules multiplies proof time if they are separate binaries; prefer grouping pure
  kernels into one proven binary with subcommands when that is compatible with the gate's
  existing contract.
- **CI**: GitHub-hosted CI cannot spend 4-6 hours or assume x86-64-only/self-hosted proof
  tooling. Keep CI on the TS mirror + parity fixtures; treat Rattle proof builds as manual or
  release-only until a cached/self-hosted path is approved. Always test the fallback path in CI.
- **Release**: binaries and theorem artifacts stay git-ignored. Shipping a Rattle backend to
  other machines needs a release artifact policy (prebuilt binaries + SHA256 + theorem + Rattle
  source commit + licence notices, or documented local build), plus an owner decision that
  x86-64 Linux is the supported platform for those modules.
- **Security**: Rattle is not security audited and its compiler/proof checker/stdlib trust base
  is non-trivial. Keep Rattle on local, bounded, pure decisions with TS validation at the
  boundary; do not put network listeners, credential handling or process supervision behind it
  without an explicit security review.
- **Upstream risk**: because Rattle is a research preview with no maintenance commitment, pin
  the compiler/source and keep the TypeScript mirror working indefinitely. A backend that cannot
  run without Rattle would make the whole IDE fragile.

## 9. What is adopted now and what waits

*Updated 2026-12-20:* the original 2026-12-19 text of this section said the gate was the only
Rattle-owned runtime decision and that `fleet-policy` waited. The `fleet-policy` v1 permission
slice was adopted on 2026-12-20 (see Phase 1 above), so the current state is below.

**Adopted now:** the Bazel-proved Rattle gate and the Bazel-proved `fleet-policy` v1 permission
slice are the Rattle-owned runtime decisions. Both have TypeScript mirrors, parity tests, honest
`rattle`/`ts` labels, private temp files, and async runtime bridges (`server/src/kernel-spawn.ts`)
with 5 s policy / 8 s gate bounds so a slow or malformed binary falls back without blocking HTTP
or SSE. Their source contracts, proof limits, unproved build warnings and parity tests are
documented in `core/rattle/README.md`, ADR 0009 and the build notes above. No other backend module
is adopted yet.

**Waits, with reasons:**

- The remaining `fleet-policy` phase 1 slices (secret-path and hidden-name rules, check-tool
  classification, image bounds, worker/protocol design and overhead measurements) wait for
  bounded contracts and parity corpora; moving regex/path heuristics without those would risk
  confinement regressions.
- `fleet-receipt`/recovery/compaction wait for phase 1's protocol and worker measurements.
- `fleet-coordinator` waits for the fleet agent/skill manifest and plan schema; its execution
  half depends on fx ACP orchestration, which belongs in the TS engine.
- HTTP/SSE daemon, ACP client, store/snapshots/search wait for Rattle to have proven
  networking/async/process/filesystem capabilities for this workload, maintainership and
  security footing, and a CI/release path; in the checked 2026-12-19 preview those are not
  proven for this use and there is no release/CI path. The native GTK window
  (`shell/fleet_ide_window.py`) is a Python shell, not a backend migration target.

## 10. Open owner decisions

1. Accept x86-64 Linux-only support for future Rattle modules, or keep Rattle optional/local?
2. Ship prebuilt Rattle binaries in releases (with hashes/theorem/source commit), or require a
   local `core:prove` build?
3. Is a single multi-command Rattle binary the preferred shape for policy/receipt/coordinator,
   or separate small binaries?
4. For `/fleet`, confirm the first executable scope: planning in shadow mode only, or opt-in
   coordinator mode with actual parallel subagent turns?
5. If Rattle upstream stays unmaintained, would the owner fund a pinned fork/vendored build for
   backend growth, or keep Rattle as a bounded verified kernel?
