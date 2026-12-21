# Architecture

Stolos does not host a model. It drives an external agent engine,
[`fx`](https://github.com/vercel-labs/fx), over **ACP** (Agent Client Protocol, a JSON-RPC
protocol over standard input and output). A **workspace** is a folder on disk. A **run** is one
conversation in a workspace, and a **turn** is one prompt plus the work it causes.

## One run, from prompt to proof

```mermaid
flowchart LR
    A["You write a prompt"] --> B["Fleet starts a turn"]
    B --> C["Agent proposes an edit<br>or shell command"]
    C --> D["Permission card:<br>you approve or reject"]
    D --> E["Tool runs;<br>old bytes are saved"]
    E --> F["Agent runs a check<br>test, build, lint, typecheck"]
    F --> G["Proof receipt is written;<br>gate returns a verdict"]
```

1. Pick a workspace folder. Stolos keeps one project record per folder.
2. Start a run and give Fleet a goal. Stolos launches `fx acp --permission-mode ask` as a child
   process over standard input/output.
3. Every run starts with the **Fleet Method**: a fixed 12-rule system prompt plus seven working
   steps shown in the right rail (Orient, Sharpen, Design, Build, Prove, Review, Compound).
   Stolos also adds any vault decisions, prose lessons and accepted lessons index it finds at the
   configured vault path. A new run in a workspace also receives a short summary of the last
   three runs there (prompt, proof, changed files and checks) from saved history, so it can
   answer follow-ups like what changed last time.
4. Tool calls stream into the transcript with diffs and raw payloads. When the agent asks for
   permission, the permission card waits for you. The **policy kernel** (the small decision
   function for permission options) chooses or validates the offered options; it is fail-closed
   when it cannot decide.
5. When a turn ends, Stolos writes the proof receipt. The gate reads it and returns a verdict,
   and the run header and right rail show the latest result. Each turn keeps an inline proof
   card that opens the full receipt. Gate checks and proof events stay in turn finish order, so
   a slow check for an earlier turn cannot overtake a later turn's proof.

`VERIFIED` means there was at least one recorded edit and a passing check after the last edit.
`NEEDS_CHECK` means edits with no passing check after the last one. `FAILED` means the last
check after the final edit failed, and the summary names the failing test or command. `DONE`
means the only changes were one-way approved actions (such as an outside-workspace delete) with
no check to run and no check claim. `CHECK_PASSED` means no edits were recorded and the last
check passed; `CHECK_FAILED` means no edits were recorded and the last check failed, with the
summary naming what failed. `NO_CHANGES` means no edits and no check were recorded. A write that
leaves a file byte-identical is not an edit, and a shell command that writes files is recorded
as a `shell` edit.

When a turn has a `done_contract`, the gate uses three verdicts instead: `VERIFIED` only when
every criterion has a valid pre-edit baseline and passing evidence after the last edit;
`NOT VERIFIED` when a mapped criterion fails or no edit happened; `INCONCLUSIVE` when a baseline
is missing, a command could not run, or a criterion does not map to post-edit evidence. An
invalid or malformed contract block is kept in the receipt as `contract_invalid` for debugging,
but the user sees a neutral note that the model's check plan was unusable and the edit is
applied, with the same one-tap Run check as an unchecked edit. Turns without a contract keep
the legacy verdicts exactly as before.

## Components

```mermaid
flowchart LR
    UI["Front end<br>React 19 + Vite<br>browser or native window"] -->|"HTTP + SSE<br>127.0.0.1:4780"| D["Stolos daemon<br>Node 26 TypeScript<br>loopback API, store, events"]
    D -->|"ACP over stdio"| FX["fx engine<br>model + tools"]
    FX -->|"permission requests"| D
    D -->|"turn receipt"| G["Rattle gate kernel<br>fleet-gate"]
    D -->|"permission options"| P["Rattle policy kernel<br>fleet-policy"]
    G -.-> M["TypeScript mirrors<br>fallback + parity tests"]
    P -.-> M
```

- **Front end (`web/`)** — React 19, Vite and Tailwind 4, with a strict TypeScript build. It
  talks only to the loopback daemon; it never runs native binaries.
- **Daemon (`server/src/`)** — Node 26 runs TypeScript directly. It serves the built screen, the
  JSON API and the Server-Sent Events stream, guards the loopback `Host`/`Origin` and content
  type, and stores state under `~/.local/share/fleet-ide/`.
- **Engine (`server/src/acp.ts`, `engine*.ts`)** — starts, resumes and stops `fx acp`, streams
  agent updates as events with a monotonic sequence number, handles permissions (a pending
  approval stays visible to cleanup until it settles and only answers its original live
  connection and active turn) and writes, takes snapshots, recovers interrupted turns and evicts
  idle engines after 15 minutes (`FLEET_IDE_IDLE_MS`, `0` disables).
- **Rattle kernels (`core/rattle/`)** — the gate (`core/rattle/src/main.rt`) and the permission
  policy kernel (`core/rattle/policy/policy.rt`) are written in
  [Rattle](https://github.com/anthropics/rattle), a research-preview language and toolchain with
  proof support. They are optional: `npm run core:prove` builds both through Rattle's Bazel
  proof rules into local, git-ignored binaries at `core/build/fleet-gate` and
  `core/build/fleet-policy`. Runtime calls run asynchronously (`server/src/kernel-spawn.ts`)
  with 5 s policy / 8 s gate timeouts, so a slow kernel cannot block HTTP or SSE. See
  [Rattle backend](rattle.md).
- **TypeScript mirrors (`server/src/gate.ts`, `server/src/policy.ts`)** — executable references
  and fallback. If a Rattle binary is missing or returns an invalid result, the mirror decides
  and the result is labelled `ts` (shown as *mirror*). A result is labelled `rattle` only when
  the binary actually ran. Parity tests (`server/test/gate-core.test.ts`,
  `server/test/evidence-gate.test.ts`, `server/test/policy-core.test.ts`) check that both agree;
  runtime uses `evaluateReceiptAsync()` / `evaluatePermissionAsync()`, while synchronous helpers
  remain only for parity/unit tests.

## Gate receipt format (v1)

```text
fleet-gate-receipt v1
turn <id>
started_at <epoch ms>
ended_at <epoch ms>
stop <reason>
[check_available <yes|no>]
[evidence_ledger v1]
[session <encoded session id>]
[evidence_event <seq> <encoded session id> <encoded turn id> <event type>]
[evidence_ref <edit|check|edit_approval|check_approval|baseline|result> <index> <seq>]
[approval <edit|check|read_only> <index> <approval> <doorClass> <encoded reason>]
[read_only <index> <epoch ms> <encoded command> <encoded rule> <exit code or -> <ok|failed|unknown>]
[contract_request <encoded request>]
[contract_late yes]
[contract_invalid <encoded reason>]
[criterion <index> <check|artifact> <encoded target> <encoded criterion> <baseline state> <baseline exit or -> <baseline at or -> <result state> <result exit or -> <result at or ->]
edit <epoch ms> <path or -> <kind> [<exit code or -> <ok|failed|unknown> <encoded command>] (shell edits carry these fields)
check <epoch ms> <pass|fail> <exit code or -> <command>
```

Contract, evidence and approval lines are optional; old receipts without them keep the legacy
classifier behavior. Every shell command carries its exit status and outcome: check lines
already had `pass|fail` and the exit code, and shell edits and `read_only` lines now add the
exit code and `ok|failed|unknown`. A failed shell command ends `NOT VERIFIED` with the command
named in one plain line, for example "The command `false` failed. The edit is still applied.".
`check_available yes|no` records whether a default or contract check can run in the workspace. A
contract that arrives after the first edit is marked `contract_late yes`, and Stolos runs its
check commands against the final edit instead of ignoring it. Approval lines appear for edits
or checks auto-allowed by a turn's reversible-edits grant (`batch_approval`), for one-way
approved edits or checks (`user_approval` with the `one-way` door class and plain reason), and
for every allowlisted read-only shell run (`auto_approval`, or `batch_approval` when a grant is
active), with the door class and plain reason. `read_only` lines record each read-only command
and the rule that allowed it, for example `read-only: git diff`; read-only runs are never hidden
and never count as edits or checks. Evidence lines store IDs and tiny resolution metadata only,
never event payloads. When `evidence_ledger v1` is present, the gate verifies every referenced
ID resolves in the receipt's own session and turn, and every edit, check, timestamped contract
baseline and timestamped result has an in-range, unique reference; a missing, duplicate,
malformed, foreign, out-of-range or unbound ID returns `INCONCLUSIVE` naming the ID and reason.

Each receipt field is percent-escaped into one safe token (whitespace, control characters and
`%` are encoded), so no field can add a line or split into another token. ACP tool `kind` and
`name` are validated and sanitized before storage. Only known verifier commands count as checks;
arbitrary scripts and inline interpreter bodies do not. The shell classifier scans pipeline and
`||` segments for writes, but those forms never count as checks.

## Project map

| Path | Role |
| --- | --- |
| `server/src/main.ts` | Daemon entrypoint. |
| `server/src/server.ts`, `server/src/routes/` | Loopback HTTP server: static `web/dist`, JSON API, SSE stream, Host/Origin and JSON content-type guards; project file/search read routes live in `routes/projects.ts` (270 lines in `server.ts` after B21 slice 1; 282 lines after B37 routes). |
| `server/src/engine.ts`, `engine-*.ts` | Session runtime split into 18 modules: starts and resumes the engine, streams ACP events, handles prompts, cancel, permissions, config, receipts, recovery and idle eviction. |
| `server/src/acp.ts` | JSON-RPC 2.0 ACP client for the `fx acp` child process (newline-delimited JSON over stdio). |
| `server/src/gate.ts`, `gate-receipt.ts`, `evidence.ts` | Receipt formatter/parser (legacy, done-contract and evidence-ledger lines), TypeScript mirror classifier, evidence ID collection/validation, async bridge (`evaluateReceiptAsync()`, 8 s timeout) to `core/build/fleet-gate`, and a synchronous helper for parity tests. |
| `server/src/done-contract.ts` | Parses the optional `<done_contract>` agent block, captures real pre-edit baselines from checks or artifact hashes, and finalizes post-edit evidence. |
| `server/src/policy.ts` | Permission policy mirror, bounded request serialiser, async bridge (`evaluatePermissionAsync()`, 5 s timeout) to `core/build/fleet-policy`, synchronous helper for parity tests and `/api/health` policy info. |
| `server/src/kernel-spawn.ts` | Shared async spawn runner for Rattle bridges: 1 MB stdout cap, timeout bounds and SIGTERM/SIGKILL cleanup, so evaluation never blocks the daemon loop. |
| `server/src/run-search.ts` | Bounded synchronous search across every run's title and stored events. |
| `server/src/session-paging-http.ts` | Validation and response helpers for paged session replay routes. |
| `server/src/tools.ts` | Tool classification: mutation vs execute, exit codes, permission options. |
| `server/src/tool-recovery.ts` | Turns unfinished tool steps into failed steps with a reason. |
| `server/src/method.ts` | Fleet Method kernel (12 rules), seven step labels and vault memory (decisions, prose lessons and capped accepted index). |
| `server/src/project-memory.ts` | Bounded one-line summaries of the last three runs in a workspace, injected into new session system prompts. |
| `server/src/lessons.ts`, `server/src/lessons-retro.ts`, `server/src/routes/lessons.ts` | Structured `lessons.json` store, generated `lessons.index.md`, evidence-checked Retro capture, two-session promotion and inbox API. |
| `server/src/fleet.ts` | Reads shared skills from `~/.agents/skills` and keeps the legacy bounded 15 s lesson helper (SIGTERM/SIGKILL, 1 MB output cap). |
| `server/src/store.ts` | JSON store and event logs under `~/.local/share/fleet-ide/`. |
| `server/src/search.ts`, `diff.ts`, `util.ts` | Bounded workspace search, edit previews, path confinement and secret-path guards. |
| `shared/tool-input.ts` | Shared tool-input string key lookup and array join for server tool helpers and web tool labels; each side keeps its own policy wrapper. |
| `shared/search-text.ts` | Shared search whitespace flatten and 48/150 snippet window for server run search and web run search; each caller keeps its own clipping, limits, ranking and query rules. |
| `server/src/buildPage.ts`, `types.ts` | Instructions page served before `web/dist` is built; shared event and record types. |
| `web/` | React 19 + Vite + Tailwind 4 screen on `@assistant-ui/react`, with adapted AI Elements parts and the house libraries listed in `web/STACK.lock.md`. |
| `web/scripts/` | Browser end-to-end suite (`e2e.mjs`), repeated first-paint control stability (`load-stability.mjs`), render check, role coverage and product rules. |
| `shell/fleet_ide_window.py` | GTK3 + WebKit2GTK 4.1 window for the local page. |
| `bin/fleet-ide` | Launcher: makes sure the daemon is up, then opens the window. |
| `core/rattle/` | Rattle source for the gate and policy kernels, and their trust notes. |
| `scripts/` | Local install, demo seeding, and the Rattle core builds. |
| `docs/adr/` | Architecture decision records. |
| `docs/DESIGN.md` | Design context: measured Day Press and Night Press tokens, spacing, icons, motion and taste rules ([ADR 0012](adr/0012-design-tooling.md)). |
