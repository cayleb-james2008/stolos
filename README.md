# Stolos

**Stolos (Fleet IDE) is a local-first coding workspace for developers who want an AI agent to edit files on their machine under explicit permission modes, with proof after every turn that says whether a check passed.**

**A local agent workspace with file edit approval modes and proof after every turn.**

[![CI](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml/badge.svg)](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/cayleb-james2008/stolos)](https://github.com/cayleb-james2008/stolos/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)
&nbsp;·&nbsp; [install guide](INSTALL.md) &nbsp;·&nbsp; [changelog](CHANGELOG.md) &nbsp;·&nbsp; [decisions](docs/adr/) &nbsp;·&nbsp; [Rattle backend plan](docs/rattle-backend-plan.md) &nbsp;·&nbsp; [releases](https://github.com/cayleb-james2008/stolos/releases)

Stolos is for a developer working on one local folder who wants an AI agent to do real work without silent write access by default. It runs on your machine, listens only on `127.0.0.1:4780`, keeps its data in one local folder, and shows the conversation, the approvals and the proof together in one window. The agent is called **Fleet** in the app.

## Why Stolos

Coding agents are fast, but two things are hard to trust: what they touched, and whether "done" means anything.

- **Approvals are explicit.** When the engine asks for permission — before a file write or shell command — a permission card shows the path, command, working folder and diff, and waits for your choice. Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy. A reversible approval card also shows the turn's file list, names the tier and reason (`Reversible:` or `One-way:`) with the same plain words used in the receipt, and shows what the grant covers: reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn. **Approve reversible edits for this turn** is the main button and Enter action, so the first approval covers the remaining reversible edits, checks, and snapshot-backed shell writes in that turn only; **Allow once** stays available for one step. Each covered or auto-allowed action writes a receipt line naming `batch_approval`, the tier used, and the same reason; read-only allowlisted shell runs in that turn also use `batch_approval`. A simple shell write inside the workspace by a safe producer command using `>` or `>>` to plain relative paths (for example `printf hello > notes.txt`) is reversible only when the turn undo snapshot can restore every target; the receipt names `reversible` and undo restores it. Read-only shell commands on the exact allowlist in `server/src/read-only.ts` (short listed forms of `pwd`, `ls`, `stat`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `printf`, `echo`, `find` without `-delete`/`-exec`, `git status`/`diff`/`log`/`show`/`branch --list`, `node --version` and `npm ls`, plus chains of those with `&&`, `;`, `|`, grouped subshells and an in-workspace `cd X && ...` step, with no redirection) run without a prompt and leave a receipt line naming the rule, for example `read-only: git diff` or `read-only: cd + pwd + ls`. A chain made only of those read-only steps and an allowlisted check (for example `pwd && git status && npm test`) is a check: it asks nothing extra under the turn grant, is recorded as a check and never as an edit, so it cannot trigger "No check ran after the last edit". There is no per-session or hidden setting that turns off one-way prompts, and the existing Auto and Full access modes are unchanged: deletes (including `rm notes.txt`), writes outside the workspace (including `> ../outside.txt`), force-push, publish or deploy, package installs, git history changes, external messages, credential access, destructive migrations, read-only tools, any write the app cannot snapshot, and any shell command not on the read-only allowlist and not a simple snapshotable inside-workspace write (including arbitrary redirection, pipes into a non-read-only command, `$(...)`, `xargs`, `sudo`, `env` prefixes, `bash -c`, `git` write subcommands, `find -delete`/`-exec` and unknown commands or flags) stay `one-way` and ask one by one, with a plain one-line reason on the card.
- **You get proof, not a promise.** Stolos records the edits and checks it observed during a turn in a plain-text **proof receipt**. A small classifier called the **gate** turns the receipt into one verdict: `VERIFIED`, `NEEDS_CHECK`, `FAILED`, `CHECK_PASSED`, `CHECK_FAILED` or `NO_CHANGES`. For a non-trivial edit task the agent can agree an optional `done_contract` before its first edit: one to three observable criteria, each with a short `criterion` label and exactly one exact check command or artifact. A label the model omits is derived from its check or artifact, and a stray closing tag after a complete criteria array is tolerated; an explicit blank label or a malformed body is rejected. The contract records the user's own request, the real pre-edit baseline, and post-edit evidence; contract turns return `VERIFIED`, `NOT VERIFIED` or `INCONCLUSIVE`, and `INCONCLUSIVE` wins when a baseline is missing or evidence is not mapped. Read-only commands such as `ls`, `cat` or `git status` do not count as checks.
- **You can undo a whole turn.** Each turn that changed workspace files shows **Undo this turn** on the turn, with the number of files it will restore. One click restores every workspace file the turn changed, including files written or changed by approved shell commands inside the workspace (files up to 2 MB), back to the state before the turn started. Files the app cannot restore, such as a file deleted outside the workspace, a file changed outside the app, or a file too large to snapshot, are named as not restored; a partial undo never reads as fully undone. The turn receipt and the file list show the restored state, and the undo state survives a reload. Turns that changed nothing show no undo control.
- **Your code stays local.** The daemon binds to loopback only, serves no remote assets, keeps state under `~/.local/share/fleet-ide/`, confines file access to the workspace and refuses secret files such as `.env` and key stores.

## Quickstart

**Requirements:** Linux, Node 26, `curl` (for `install-local.sh` and the launcher), [`fx`](https://github.com/vercel-labs/fx) 0.0.21 on `PATH` and logged in to run real agent turns. Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error. Python 3 with PyGObject and WebKit2GTK 4.1 is needed only for the native window. Without `fx`, the daemon, tests and browser suite still run. Fleet Method memory reads `decisions.md`, hand-editable prose `lessons.md` and the accepted lessons index `lessons.index.md` from the vault folder. The default is `~/Work/vault`. Set it in Settings → Method → Vault path (saved as the `vaultPath` setting) or with the `FLEET_IDE_VAULT` environment variable; the saved setting overrides the env var, which overrides the default. The vault folder is optional at the default path: missing files are omitted. A configured path that is missing, unreadable or unsafe fails the run with a visible error.

Copy-paste install:

```sh
git clone https://github.com/cayleb-james2008/stolos.git
cd stolos
npm --prefix web ci && npm run build && ./scripts/install-local.sh
fleet-ide
```

`fleet-ide` opens the native window and starts the daemon if needed. You can also open `http://127.0.0.1:4780/` in a browser. Use `fleet-ide serve`, `fleet-ide status` and `fleet-ide stop` to manage the daemon. `fleet-ide status` prints the health JSON and shows whether systemd or a nohup process started the daemon; `fleet-ide stop` stops both modes.

If you use a coding agent, send it this prompt instead and it will follow [INSTALL.md](INSTALL.md):

```text
Install Stolos (Fleet IDE) from https://github.com/cayleb-james2008/stolos
```

## Screenshots

The same finished run in the two themes. System is the default and follows your desktop scheme. Day Press is the light theme; Night Press is the dark one. **Night Press** uses a neutral graphite dark ramp and **Day Press** uses a neutral paper light ramp, with monochrome ink primary buttons and one restrained teal accent ([ADR 0011](docs/adr/0011-unslop-quiet-workbench.md)).

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/run-desktop-light.png" alt="Stolos desktop run view in the Day Press light theme" width="100%"><br>
      <sub><b>Desktop, Day Press (light).</b> The run view shows the prompt, the edit and check, and a VERIFIED proof card.</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/run-desktop-dark.png" alt="Stolos desktop run view in the Night Press dark theme" width="100%"><br>
      <sub><b>Desktop, Night Press (dark).</b> The same run: transcript in the center, context and proof on the right.</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="docs/images/run-phone-light.png" alt="Stolos phone run view in the Day Press light theme" width="220"><br>
      <sub><b>Phone, Day Press (light).</b> The same run at 390 px with the session drawer tucked behind Sessions.</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/images/run-phone-dark.png" alt="Stolos phone run view in the Night Press dark theme" width="220"><br>
      <sub><b>Phone, Night Press (dark).</b> The phone layout keeps the proof and the next action in reach.</sub>
    </td>
  </tr>
</table>

These screenshots come from a local demo run in the fake engine used by the tests. They show the real interface and themes; no private paths or folders are included. The capture machine had the locally proved Rattle kernels built, so the proof area says Rattle core; a fresh clone uses the TypeScript mirrors until you build them.

## How it works

Stolos does not host a model. It drives an external agent engine, [`fx`](https://github.com/vercel-labs/fx), over **ACP** (Agent Client Protocol, a JSON-RPC protocol over standard input and output). A **workspace** is a folder on disk. A **run** is one conversation in a workspace, and a **turn** is one prompt plus the work it causes.

### One run, from prompt to proof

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
2. Start a run and give Fleet a goal. Stolos launches `fx acp --permission-mode ask` as a child process over standard input/output.
3. Every run starts with the **Fleet Method**: a fixed 12-rule system prompt plus seven working steps shown in the right rail (Orient, Sharpen, Design, Build, Prove, Review, Compound). Stolos also adds any vault decisions, prose lessons and accepted lessons index it finds at the configured vault path. A new run in a workspace also receives a short summary of the last three runs there (prompt, proof, changed files and checks) from saved history, so it can answer follow-ups like what changed last time.
4. Tool calls stream into the transcript with diffs and raw payloads. When the agent asks for permission, the permission card waits for you. The **policy kernel** (the small decision function for permission options) chooses or validates the offered options; it is fail-closed when it cannot decide.
5. When a turn ends, Stolos writes the proof receipt. The gate reads it and returns a verdict, and the run header and right rail show the latest result. Each turn keeps an inline proof card that opens the full receipt. Gate checks and proof events stay in turn finish order, so a slow check for an earlier turn cannot overtake a later turn's proof.

`VERIFIED` means there was at least one recorded edit and a passing check after the last edit. `NEEDS_CHECK` means edits with no passing check after the last one. `FAILED` means the last check after the final edit failed, and the summary names the failing test or command. `DONE` means the only changes were one-way approved actions (such as an outside-workspace delete) with no check to run and no check claim. `CHECK_PASSED` means no edits were recorded and the last check passed; `CHECK_FAILED` means no edits were recorded and the last check failed, with the summary naming what failed. `NO_CHANGES` means no edits and no check were recorded. A write that leaves a file byte-identical is not an edit, and a shell command that writes files is recorded as a `shell` edit.

When a turn has a `done_contract`, the gate uses three verdicts instead: `VERIFIED` only when every criterion has a valid pre-edit baseline and passing evidence after the last edit; `NOT VERIFIED` when a mapped criterion fails or no edit happened; `INCONCLUSIVE` when a baseline is missing, a command could not run, or a criterion does not map to post-edit evidence. An invalid or malformed contract block is kept in the receipt as `contract_invalid` for debugging, but the user sees a neutral note that the model's check plan was unusable and the edit is applied, with the same one-tap Run check as an unchecked edit. Turns without a contract keep the legacy verdicts exactly as before.

### Architecture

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

- **Front end (`web/`)** — React 19, Vite and Tailwind 4, with a strict TypeScript build. It talks only to the loopback daemon; it never runs native binaries.
- **Daemon (`server/src/`)** — Node 26 runs TypeScript directly. It serves the built screen, the JSON API and the Server-Sent Events stream, guards the loopback `Host`/`Origin` and content type, and stores state under `~/.local/share/fleet-ide/`.
- **Engine (`server/src/acp.ts`, `engine*.ts`)** — starts, resumes and stops `fx acp`, streams agent updates as events with a monotonic sequence number, handles permissions (a pending approval stays visible to cleanup until it settles and only answers its original live connection and active turn) and writes, takes snapshots, recovers interrupted turns and evicts idle engines after 15 minutes (`FLEET_IDE_IDLE_MS`, `0` disables).
- **Rattle kernels (`core/rattle/`)** — the gate (`core/rattle/src/main.rt`) and the permission policy kernel (`core/rattle/policy/policy.rt`) are written in [Rattle](https://github.com/anthropics/rattle), a research-preview language and toolchain with proof support. They are optional: `npm run core:prove` builds both through Rattle's Bazel proof rules into local, git-ignored binaries at `core/build/fleet-gate` and `core/build/fleet-policy`. Runtime calls run asynchronously (`server/src/kernel-spawn.ts`) with 5 s policy / 8 s gate timeouts, so a slow kernel cannot block HTTP or SSE.
- **TypeScript mirrors (`server/src/gate.ts`, `server/src/policy.ts`)** — executable references and fallback. If a Rattle binary is missing or returns an invalid result, the mirror decides and the result is labelled `ts` (shown as *mirror*). A result is labelled `rattle` only when the binary actually ran. Parity tests (`server/test/gate-core.test.ts`, `server/test/evidence-gate.test.ts`, `server/test/policy-core.test.ts`) check that both agree; runtime uses `evaluateReceiptAsync()` / `evaluatePermissionAsync()`, while synchronous helpers remain only for parity/unit tests.

### What is verified and what is not

- **Verified by machine (local build):** the Rattle gate kernel and the permission policy kernel have proofs produced by `npm run core:prove`. The theorem covers the MIR proof of the two programs plus Rattle's logic, stdlib and backend chain. Parity against the TypeScript mirrors is tested, not proved.
- **Trusted, not covered by the proof:** Rattle's self-hosted compiler, its AnTT checker and the stdlib modules Rattle marks unproved. The proof says the kernels classify inputs as specified; it does not prove that your check command is a good test or that the agent's edit is correct.
- **In CI:** the Rattle binaries are not present, so CI runs the TypeScript mirrors,   labels results `ts`, and skips the two binary parity tests. CI uses the fake `fx` engine; real `fx` turns are not tested in CI.
- **Not shipped:** the proved binaries are local artifacts and are not committed or released. A fresh clone uses the mirrors.

More detail on the trust boundary is in [`core/rattle/README.md`](core/rattle/README.md), [ADR 0005](docs/adr/0005-attachments-search-undo-and-proved-core.md) and [ADR 0009](docs/adr/0009-rattle-backend-and-fleet-engine.md).

### Gate receipt format (v1)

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

Contract, evidence and approval lines are optional; old receipts without them keep the legacy classifier behavior. Every shell command carries its exit status and outcome: check lines already had `pass|fail` and the exit code, and shell edits and `read_only` lines now add the exit code and `ok|failed|unknown`. A failed shell command ends `NOT VERIFIED` with the command named in one plain line, for example "The command `false` failed. The edit is still applied.". `check_available yes|no` records whether a default or contract check can run in the workspace. A contract that arrives after the first edit is marked `contract_late yes`, and Stolos runs its check commands against the final edit instead of ignoring it. Approval lines appear for edits or checks auto-allowed by a turn's reversible-edits grant (`batch_approval`), for one-way approved edits or checks (`user_approval` with the `one-way` door class and plain reason), and for every allowlisted read-only shell run (`auto_approval`, or `batch_approval` when a grant is active), with the door class and plain reason. `read_only` lines record each read-only command and the rule that allowed it, for example `read-only: git diff`; read-only runs are never hidden and never count as edits or checks. Evidence lines store IDs and tiny resolution metadata only, never event payloads. When `evidence_ledger v1` is present, the gate verifies every referenced ID resolves in the receipt's own session and turn, and every edit, check, timestamped contract baseline and timestamped result has an in-range, unique reference; a missing, duplicate, malformed, foreign, out-of-range or unbound ID returns `INCONCLUSIVE` naming the ID and reason.

Each receipt field is percent-escaped into one safe token (whitespace, control characters and `%` are encoded), so no field can add a line or split into another token. ACP tool `kind` and `name` are validated and sanitized before storage. Only known verifier commands count as checks; arbitrary scripts and inline interpreter bodies do not. The shell classifier scans pipeline and `||` segments for writes, but those forms never count as checks.

## Limits

- **Rattle is a research preview.** It is not production ready, is not maintained or security audited, and its proved kernels target x86-64 Linux. Moving more backend logic into Rattle is planned, not done ([Rattle backend plan](docs/rattle-backend-plan.md)).
- **Linux only today.** The native window needs GTK3 and WebKit2GTK 4.1; without them, use the browser page.
- **Real turns need `fx`.** Stolos does not vendor the engine. Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run fails with the `fx` login error. Ask asks before file edits made through Stolos. Auto and Full access skip those file edit approvals. Shell command approval follows the `fx` permission requests and Stolos policy. A reversible approval card also shows the turn's file list, names the tier and reason (`Reversible:` or `One-way:`) with the same plain words used in the receipt, and shows what the grant covers: reversible edits, checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn. **Approve reversible edits for this turn** is the main button and Enter action, so the first approval covers the remaining reversible edits, checks, and snapshot-backed shell writes in that turn only; **Allow once** stays available for one step. Each covered or auto-allowed action writes a receipt line naming `batch_approval`, the tier used, and the same reason; read-only allowlisted shell runs in that turn also use `batch_approval`. A simple shell write inside the workspace by a safe producer command using `>` or `>>` to plain relative paths (for example `printf hello > notes.txt`) is reversible only when the turn undo snapshot can restore every target; the receipt names `reversible` and undo restores it. Read-only shell commands on the exact allowlist in `server/src/read-only.ts` (short listed forms of `pwd`, `ls`, `stat`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `printf`, `echo`, `find` without `-delete`/`-exec`, `git status`/`diff`/`log`/`show`/`branch --list`, `node --version` and `npm ls`, plus chains of those with `&&`, `;`, `|`, grouped subshells and an in-workspace `cd X && ...` step, with no redirection) run without a prompt and leave a receipt line naming the rule, for example `read-only: git diff` or `read-only: cd + pwd + ls`. A chain made only of those read-only steps and an allowlisted check (for example `pwd && git status && npm test`) is a check: it asks nothing extra under the turn grant, is recorded as a check and never as an edit, so it cannot trigger "No check ran after the last edit". There is no per-session or hidden setting that turns off one-way prompts, and the existing Auto and Full access modes are unchanged: deletes (including `rm notes.txt`), writes outside the workspace (including `> ../outside.txt`), force-push, publish or deploy, package installs, git history changes, external messages, credential access, destructive migrations, read-only tools, any write the app cannot snapshot, and any shell command not on the read-only allowlist and not a simple snapshotable inside-workspace write (including arbitrary redirection, pipes into a non-read-only command, `$(...)`, `xargs`, `sudo`, `env` prefixes, `bash -c`, `git` write subcommands, `find -delete`/`-exec` and unknown commands or flags) stay `one-way` and ask one by one, with a plain one-line reason on the card.
- **Solo runs.** Stolos runs one agent per run and does not create subagents.
- **ACP support.** Stolos implements three inbound ACP methods: `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound requests get a method-not-implemented error. Unknown `session/update` variants show one visible notice per variant in a run episode, naming the variant, instead of being dropped silently.
- **Vault memory is optional.** Fleet Method reads `decisions.md`, legacy `lessons.md` and accepted `lessons.index.md` from the vault path (default `~/Work/vault`). `lessons.index.md` has one line per accepted lesson, a hard cap of 50 lines, 160 characters per line and a 2,000-token budget. Full lesson bodies stay in `lessons.json` and load on demand in the Lesson inbox. A configured path that is missing, unreadable or unsafe fails the run with an error shown in the app; a corrupt store fails visibly without a partial write.
- **Single user, single machine.** Loopback only, by design. There are no accounts, cloud sync or collaboration.
- **What the verdict does not say.** `VERIFIED` means a recorded check command exited successfully after the last edit, or every done-contract criterion matched its baseline and passed after the last edit. It still does not prove the criteria cover every part of the user's request.

## Reference

### What else it does

- **Review and undo.** The **Changes** sheet lists every changed file. File edits made through the edit tools or the file API carry the approved diff, and the previous bytes are snapshotted from the file as it is read at execution time before the edit (files up to 2 MB), never from a preview before approval; a rejected or no-op edit keeps no snapshot. A file snapshot can be restored from the same sheet. Shell commands that write files appear as `shell` changes with no diff preview. Each turn that changed files also has **Undo this turn** on the turn: one action restores every workspace file from that turn, including approved shell writes, back to the state before the turn started, or names the files it cannot restore (for example an outside-workspace delete) with the reason. The turn receipt and the Changes list show restored files as restored and a partial result as partially undone. Turn undo baselines and results are saved under `~/.local/share/fleet-ide/undo/` and removed with the run.
- **Done contract.** On a non-trivial edit task the method prompt gives the exact JSON shape and tells the agent to send one `<done_contract>` block before its first edit: `{"criteria":[{"criterion":"<observable result>","check":"<exact shell command>"}]}`, one to three criteria, each with a short `criterion` label and exactly one `check` command or `artifact` path. It also tells the agent to run its check after any later command that could change files or state. Pure questions and tiny edits skip the block. If a model omits the label but names a valid check or artifact, Stolos derives the label from it, and a stray closing tag after complete criteria is tolerated; an explicit blank label or a malformed body is still invalid. Stolos fills the user request from the exact turn message, captures check/artifact baselines before the first edit, and reads the same criterion after the last edit. The run header and proof sheet show the contract, baseline, evidence and verdict first; raw checks open on demand. Turns without a contract behave as before. New proofs, receipts and contract verdicts carry read-only replay links to the exact diff, check output, approval or baseline event; old records without evidence fields render unchanged with no link area. An edit with no check after it shows a neutral \"Edit applied, not checked yet\" state instead of a failure; an invalid check plan shows the neutral unusable-plan note, and once a recorded check passes after the edit the note says that check passed instead of asking for another check. When the done contract names a check command or the project has a default check (for example `npm test`), one tap on **Run check** runs it and shows the real verdict; when no check exists, the sheet says so in one line. A successful outside-workspace delete approved one-way shows \"Done and recorded, nothing to check\" and its receipt names the one-way approval; a check that ran after it still decides `VERIFIED` or `FAILED` strictly. Any other successful one-way change with no check keeps the neutral `NEEDS_CHECK` state with the note \"One-way change approved; no check ran after the last edit.\" instead of an unclear failure, and its receipt names the approval and tier.
- **Files and search.** The workspace path opens a read-only file browser with text preview (512 KB cap, binary-safe) and content search. **Search** in the run header finds text in the current run, or switch to **All runs** to search every run's title, messages, tool output and proofs; results group by run and open the selected one.
- **Attachments.** Up to 4 PNG/JPEG/WebP/GIF images (4 MB each) by paperclip, paste or drag and drop, sent to the engine as ACP image blocks and replayed after reload.
- **Restart and failure safety.** A daemon restart closes any turn or permission left open as `connection_lost`, event numbering continues, and unfinished tool steps become failed steps with a reason instead of a stuck "Running" card. A slow approval check settles once even if the run is closed, cancelled, disconnected or reconnected meanwhile, and it never writes after the approval is no longer valid. On stop, the daemon waits for its `fx` child to exit and kills it after a bounded grace. Losing the daemon connection shows a reconnecting banner and blocks the composer until it is back. If a session log write fails, live events stay on screen with a warning notice and `/api/health` plus `/api/state` report `logs.incomplete`; the next successful write clears the flag and records a recovery notice that earlier events are missing after reload. Lesson recording has a 15 s timeout with SIGKILL escalation and a 1 MB output cap.
- **Long runs.** Large session logs are compacted atomically when a turn ends. Replay loads the newest 300 compacted events first and **Load earlier history** fetches older pages; early slash commands and latest usage, config and proof metadata travel with the page.
- **Method and memory.** Every run starts with the Fleet Method kernel as its system prompt, plus vault decisions, prose lessons and the accepted lessons index from the configured vault path. New runs in a workspace also receive a short bounded summary of the last three runs there (latest work turn's prompt, proof verdict, changed files and checks) from saved run history, so a fresh session can answer what changed last time without the user pasting old transcripts; the current session is never included, secrets are redacted, and quoted prompts are marked as untrusted history. When a run ends, Stolos captures evidence-linked lesson proposals automatically from real session events: each carries a session id, turn id and the real proof or receipt when one exists; candidates with no traceable moment are dropped. Review proposals in the **Lesson inbox** from the sidebar or command palette: Accept adds one line to `lessons.index.md`, and Reject requires a short reason. A lesson seen in two separate sessions becomes a proposed check or policy rule; nothing installs itself. Existing `lessons.md` stays hand-editable and is never rewritten. Typing `/` in the composer lists the engine's slash commands.

### Project map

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
| `docs/DESIGN.md` | Design context: measured Day Press and Night Press tokens, spacing, icons, motion and taste rules ([ADR 0012](docs/adr/0012-design-tooling.md)). |

### Local data and privacy

- State, session logs, receipts, prompt images and undo snapshots live under `~/.local/share/fleet-ide/` and nowhere else. A corrupt `state.json` is moved aside, never overwritten. An unreadable existing `state.json` stops startup and is left untouched; a failed save keeps the state dirty and retries with bounded backoff.
- The server binds to `127.0.0.1`, always requires a loopback `Host`, rejects an `Origin` header when present if it is not loopback, and requires `Content-Type: application/json` for mutations. No remote assets are served.
- File reads, writes, previews, search and snapshots are confined to the workspace, and symlink escapes are rejected. Non-regular files such as FIFOs are rejected before any read, and writes replace the target through a same-directory temp file and atomic rename so a failed write leaves the original bytes intact. Secret files (dotenv files, key stores, credential files) are never read, listed, previewed, searched or snapshotted.
- No credentials are stored here. `fx` keeps its own login.

### Develop and test

```sh
npm --prefix web ci         # web dependencies (the server has none)
npm test                    # server unit tests, node --test
npm run typecheck           # web + server TypeScript
npm run build               # Vite build to web/dist
npm run roles               # house library role coverage
npm run e2e                 # build + isolated daemon with a fake fx + Chromium, full user path
npm run smoke:fx            # optional local real-fx smoke (never run in CI)
npm run seed                # create a demo run through the live API
npm run gate                # render check against a seeded daemon on :4780 (screenshots in web/.shots/)
```

`npm run smoke:fx` is optional and local. It starts an isolated daemon on a free loopback port with a temp workspace under `~/Work/scratch`, sends one no-tool prompt to the real `fx` binary (`FLEET_IDE_FX` or the standard lookup), and prints the result. It is never run in CI, skips cleanly when `fx` is missing, and does not touch the daemon on `:4780`, `web/dist` or vault notes. A logged-out `fx` fails with the `fx` login error.

CI runs the unit tests, typecheck, build, role coverage, a gitleaks secret scan, the browser suite and the render check on pushes to `main` and on pull requests. See [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) for the rules the checks enforce.

## Docs and more

- **Setup and use:** [INSTALL.md](INSTALL.md) · [GLOSSARY.md](GLOSSARY.md) (every internal word in one place)
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md) · [CODING_STANDARDS.md](CODING_STANDARDS.md) · [AGENTS.md](AGENTS.md) (agent and contributor rules) · [SECURITY.md](SECURITY.md)
- **Decisions and history:** [CHANGELOG.md](CHANGELOG.md) · [docs/adr/](docs/adr/) · [Rattle backend plan](docs/rattle-backend-plan.md) · [releases](https://github.com/cayleb-james2008/stolos/releases)
- **Factory records:** [.factory/](.factory/) (control, short state, open backlog, short log)

## License

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party parts keep their own licences: Rattle and `fx` (Apache-2.0), `@assistant-ui/react` (MIT), adapted AI Elements and Tremor parts (Apache-2.0, in `web/THIRD-PARTY-LICENSES/`), Motion Primitives, COSS UI, Cult UI, Kibo UI, Vaul, Sonner and Motion (MIT), Lucide (ISC) and the Geist fonts (OFL 1.1). Details are in `NOTICE` and `web/STACK.lock.md`. The publication decision is [ADR 0006](docs/adr/0006-publication-and-licence.md).
