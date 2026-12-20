# Stolos

**Fleet IDE: a local-first agent workspace where a coding agent runs real turns, asks before it touches files, and leaves a checked proof of every turn.**

[![CI](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml/badge.svg)](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml)
&nbsp;·&nbsp; [install guide](INSTALL.md) &nbsp;·&nbsp; [changelog](CHANGELOG.md) &nbsp;·&nbsp; [decisions](docs/adr/) &nbsp;·&nbsp; [Rattle backend plan](docs/rattle-backend-plan.md) &nbsp;·&nbsp; [releases](https://github.com/cayleb-james2008/stolos/releases) &nbsp;·&nbsp; MIT

Stolos (στόλος) is Greek for fleet. The app is a three-column desktop workspace: projects, runs
and menu actions on the left, the conversation in the center, and a right rail with context use,
proof, the seven Fleet Method steps and available skills. It listens only on `127.0.0.1:4780`,
drives the [`fx`](https://github.com/vercel-labs/fx) agent engine over ACP, and keeps all its data
in one folder on your machine. Two flat themes follow the system: **Night Press** (dark) and
**Day Press** (light), in the Kairos visual system described in [ADR 0010](docs/adr/0010-kairos-visual-system.md).

## Install

**Send this repo to your agent:**

```text
Install Stolos (Fleet IDE) from https://github.com/cayleb-james2008/stolos
```

The agent follows [INSTALL.md](INSTALL.md): it checks the requirements, builds the screen,
installs the launcher and desktop entry for the current user, and confirms `fleet-ide status`.

**Or run it yourself:**

```sh
git clone https://github.com/cayleb-james2008/stolos.git && cd stolos \
  && npm --prefix web ci && npm run build && ./scripts/install-local.sh
```

Then `fleet-ide` opens the native window (starting the daemon if needed), or open
`http://127.0.0.1:4780/` in any browser. `fleet-ide serve`, `fleet-ide status` and
`fleet-ide stop` manage the daemon.

Requirements: Node 26 (see `.nvmrc`; the server runs TypeScript directly with type stripping),
`fx` 0.0.21 on `PATH` and logged in to run real agent turns, and Python 3 with PyGObject and
WebKit2GTK 4.1 for the native window only. Without `fx` the daemon, tests and browser suite still
run, and the screen says how to install and log in before any run is attempted.

## What it does

- **Approval before action.** Before a file write or shell command, a permission card shows the
  path, command, working folder and diff. Nothing is edited or executed until you choose. Ask,
  auto and full-access modes are supported.
- **A proof for every turn.** The engine records the edits and checks it observed into a receipt,
  and the gate classifies it as `VERIFIED`, `NEEDS_CHECK`, `FAILED` or `NO_CHANGES`. Each turn
  leaves an inline proof card that opens the full receipt.
- **Honest checks.** Only verification commands (tests, build, lint, typecheck, a script, an
  assertion) count as checks. Read-only inspection (`cat`, `ls`, `git status`, `rg`) does not, a
  write that leaves a file byte-identical is not an edit, and shell commands that write files are
  recorded as `shell` edits.
- **Review and undo.** The **Changes** sheet lists every changed file with the diff that was
  approved. Before an edit, the previous bytes are snapshotted (files up to 2 MB) and can be
  restored from the same sheet.
- **Files and search.** The workspace path opens a read-only file browser with text preview
  (512 KB cap, binary-safe) and content search. **Search** in the run header finds text in the
  current run, or switch to **All runs** to search every run's title, messages, tool output and
  proofs; results group by run and open the selected run.
- **Attachments.** Up to 4 PNG/JPEG/WebP/GIF images (4 MB each) by paperclip, paste or drag and
  drop, sent to the engine as ACP image blocks and replayed after reload.
- **Restart and failure safety.** A daemon restart closes any turn or permission left open as
  `connection_lost`, event numbering continues where it stopped, and unfinished tool steps become
  failed steps with a reason instead of a stuck "Running" card. Losing the daemon connection shows
  a reconnecting banner and blocks the composer until it is back.
- **Long runs.** Idle engines close after 15 minutes (`FLEET_IDE_IDLE_MS`, `0` disables) and the
  next prompt resumes the session. Large session logs are compacted atomically when a turn ends.
  Replay loads the newest 300 compacted events first and **Load earlier history** fetches older
  pages; early slash commands and latest usage, config and proof metadata travel with the page.
- **Fleet Method and memory.** Every turn gets the Fleet Method kernel as its system prompt, plus
  the vault's decisions and lessons. A lesson can be recorded at any time from the sidebar or
  command palette. Typing `/` in the composer lists the engine's slash commands.

## How a run works

1. Pick a workspace folder in the start plate or the sidebar. Fleet keeps one project record per
   folder.
2. Start a run and give it a goal. The engine starts an `fx acp --permission-mode ask` child
   process over stdio and sends the Fleet Method kernel, then the vault's decisions and lessons.
3. Tool calls stream into the transcript with diffs and raw payloads. Permission cards wait for
   you; long diffs expand to a full review preview.
4. When the turn ends, the engine writes a receipt and the gate returns a verdict and its source:
   `rattle` when the Rattle core binary ran, `ts` (shown as *mirror*) when the TypeScript mirror
   decided. The run header and right rail track the latest verdict.

### Gate receipt format (v1)

```text
fleet-gate-receipt v1
turn <id>
started_at <epoch ms>
ended_at <epoch ms>
stop <reason>
edit <epoch ms> <path or -> <kind>
check <epoch ms> <pass|fail> <exit code or -> <command>
```

`VERIFIED` means at least one edit and a passing check after the last edit. `NEEDS_CHECK` means
edits with no check after the last one. `FAILED` means the last check after the final edit failed.
`NO_CHANGES` means no edits were recorded.

The gate core is written in [Rattle](https://github.com/anthropics/rattle)
(`core/rattle/src/main.rt`), and the first policy kernel (`core/rattle/policy/policy.rt`,
permission option decisions) is also Rattle. `npm run core:prove` builds both through Rattle's
Bazel proof rules; the resulting binaries at `core/build/fleet-gate` and
`core/build/fleet-policy` are local, git-ignored artifacts. The TypeScript mirrors in
`server/src/gate.ts` and `server/src/policy.ts` are the executable references and the fallback
when a binary is missing or returns an invalid result; `server/test/gate-core.test.ts` and
`server/test/policy-core.test.ts` check that both agree. What the proof covers and what stays
trusted (Rattle's self-hosted compiler, its AnTT checker and the stdlib modules it marks
unproved) is in [`core/rattle/README.md`](core/rattle/README.md) and
[ADR 0005](docs/adr/0005-attachments-search-undo-and-proved-core.md). Rattle is a research
preview, not production ready, and moving more backend logic into it is planned, not done: see
the [Rattle backend plan](docs/rattle-backend-plan.md) and
[ADR 0009](docs/adr/0009-rattle-backend-and-fleet-engine.md).

## Architecture

| Path | Role |
| --- | --- |
| `server/src/main.ts` | Daemon entrypoint. |
| `server/src/server.ts` | Loopback HTTP server: static `web/dist`, JSON API, SSE stream, Host/Origin and JSON content-type guards. |
| `server/src/engine.ts` | Session runtime: starts and resumes the engine, streams ACP events as Fleet events, handles prompts, cancel, permissions, config, receipts and idle eviction. |
| `server/src/acp.ts` | JSON-RPC 2.0 ACP client for the `fx acp` child process (newline-delimited JSON over stdio). |
| `server/src/engine-*.ts` | Split engine modules: turn lifecycle, connection, requests, operations, notifications, permissions, recovery, context and events. |
| `server/src/gate.ts` | Receipt formatter and parser, the TypeScript mirror classifier, and the bridge to `core/build/fleet-gate`. |
| `server/src/policy.ts` | Permission policy mirror, bounded request serialiser, bridge to `core/build/fleet-policy` and `/api/health` policy info. |
| `server/src/run-search.ts` | Bounded synchronous search across every run's title and stored events. |
| `server/src/session-paging-http.ts` | Validation and response helpers for paged session replay routes. |
| `server/src/tools.ts` | Tool classification: mutation vs execute, exit codes, permission options. |
| `server/src/tool-recovery.ts` | Turns unfinished tool steps into failed steps with a reason. |
| `server/src/method.ts` | Fleet Method kernel (12 rules), the seven step labels, and vault memory. |
| `server/src/fleet.ts` | Reads shared skills from `~/.agents/skills` and appends lessons to the vault. |
| `server/src/store.ts` | JSON store and event logs under `~/.local/share/fleet-ide/`. |
| `server/src/search.ts`, `diff.ts`, `util.ts` | Bounded workspace search, edit previews, path confinement and secret-path guards. |
| `server/src/buildPage.ts`, `types.ts` | The instructions page served before `web/dist` is built; shared event and record types. |
| `web/` | React 19 + Vite + Tailwind 4 screen on `@assistant-ui/react`, with adapted AI Elements parts and the house libraries listed in `web/STACK.lock.md`. |
| `web/scripts/` | Browser end-to-end suite (`e2e.mjs`), render check, role coverage and product rules. |
| `shell/fleet_ide_window.py` | GTK3 + WebKit2GTK 4.1 window for the local page. |
| `bin/fleet-ide` | Launcher: makes sure the daemon is up, then opens the window. |
| `core/rattle/` | Gate core source in Rattle and its trust notes. |
| `scripts/` | Local install, demo seeding, and the Rattle core builds. |
| `docs/adr/` | Architecture decision records. |

### Local data and privacy

- State, session logs, receipts, prompt images and undo snapshots live under
  `~/.local/share/fleet-ide/` and nowhere else. A corrupt `state.json` is moved aside, never
  overwritten.
- The server binds to `127.0.0.1`, requires a loopback `Host`/`Origin`, and requires
  `Content-Type: application/json` for mutations. No remote assets are served.
- File reads, writes, previews, search and snapshots are confined to the workspace, and symlink
  escapes are rejected. Secret files (dotenv files, key stores, credential files) are never read, listed,
  previewed, searched or snapshotted.
- No credentials are stored here. `fx` keeps its own login.

## Develop and test

```sh
npm --prefix web ci         # web dependencies (the server has none)
npm test                    # server unit tests, node --test (168 tests)
npm run typecheck           # web + server TypeScript
npm run build               # Vite build to web/dist
npm run roles               # house library role coverage
npm run e2e                 # build + isolated daemon with a fake fx + Chromium, full user path
npm run seed                # create a demo run through the live API
npm run gate                # render check against a seeded daemon on :4780 (screenshots in web/.shots/)
```

CI runs the unit tests, typecheck, build, role coverage, a gitleaks secret scan, the browser suite
and the render check on every push and pull request. See [CONTRIBUTING.md](CONTRIBUTING.md) and
[AGENTS.md](AGENTS.md) for the rules the checks enforce.

## Limits

- Built and tested on Linux. The native window needs GTK3 and WebKit2GTK 4.1; without them, use
  the browser page.
- Real agent turns need `fx` 0.0.21 and its login. The engine is external and not vendored.
- The proved Rattle gate and policy binaries are built on the author's machine and are not
  shipped. A fresh clone, and CI, use the TypeScript mirrors and label results that way.
  `npm run core:build` and `npm run core:prove` need the Rattle toolchain and Bazel 9. Rattle is
  a research preview, not production ready.
- Single user, single machine, loopback only, by design.

## License

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party parts keep their own licences:
Rattle and `fx` (Apache-2.0), `@assistant-ui/react` (MIT), adapted AI Elements and Tremor parts
(Apache-2.0, in `web/THIRD-PARTY-LICENSES/`), Motion Primitives, COSS UI, Cult UI, Kibo UI, Vaul,
Sonner and Motion (MIT), Lucide (ISC) and the Geist fonts (OFL 1.1). Details are in `NOTICE` and
`web/STACK.lock.md`. The publication decision is [ADR 0006](docs/adr/0006-publication-and-licence.md).
