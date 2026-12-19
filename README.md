# Fleet IDE — Stolos

[![CI](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml/badge.svg)](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml)

Stolos is the Greek word for fleet (στόλος), transliterated. This folder is the author's checkout;
the app itself works from any path (all paths derive from the project location).

Fleet is a local-first Agentic IDE: a three-column desktop workspace where an agent runs a real
turn, asks for approval before touching files, and leaves a proof behind. It listens only on
`127.0.0.1:4780`, uses the Fleet Method on every turn, and stores its data in one folder on this
machine.

The left column holds projects, sessions and menu actions; the conversation runs in the center;
the right rail shows context, proof, method and skills. Two flat themes follow the system by
default: **Night Press** (near-black Kairos blue with a faint grid, dark, neon mint/cyan and hot
pink signals) and **Day Press** (cool paper, light) with small uppercase monospace labels,
compact thin-border cards, glow dots, rings, sparklines and radar arcs. See ADR 0002 and its
Kairos amendment in ADR 0010.

## Status (2026-12-19)

- **Running now**: window shell, local daemon, fx ACP engine, Fleet Method kernel, permission
  cards, the three-column screen, and the proof gate.
- **Proof gate**: the **Bazel-proved Rattle core** at `core/build/fleet-gate` decides receipts
  and is labelled `rattle` with its core hash. Built by `npm run core:prove` through Rattle's
  Bazel proof rules (`rattle_binary`, `@rattle//library/std`): the author's installed binary
  hashes `5d251fdcd188703d…` with verdict theorem artifact `87cc3773008dcdb9…` (kept beside it as
  `core/build/fleet-gate.theorem`, git-ignored). Rattle's MIR proof verdict checked the gate
  program and the logic/stdlib/backend theorem chain; per Rattle's README the self-hosted
  compiler, the AnTT proof-checker implementation and the stdlib's explicitly declared unproved
  modules remain trusted, and functional equivalence with the TypeScript mirror in
  `server/src/gate.ts` (the executable reference and fallback) is checked by
  `server/test/gate-core.test.ts`, not formally proved. A live seeded run ended `VERIFIED`,
  `source rattle`, 1 edit, 1 check.
- **Rattle toolchain**: bootstrapped from `anthropics/rattle` (Apache-2.0) on this machine:
  Stages 4 and 5 matched byte for byte, compiler sha256
  `f33002fbf311d44a…` (the live core hash is always reported by `/api/health`). The bootstrapped compiler
  and standard-library artifacts are bundled in `core/rattle-build/` (git-ignored);
  `core/rattle/src/main.rt` is the gate source. `npm run core:build` rebuilds the unproved
  CLI core (`--unproved`) with the bundled compiler; `npm run core:prove` builds the proved
  binary through Bazel 9 from Rattle upstream source + bootstrapped compiler/AnTT (kept in
  `core/rattle-proved-build/`, git-ignored) and installs it, keeping the previous binary as
  `core/build/fleet-gate.prev`. The backend direction and staged migration are in
  [`docs/rattle-backend-plan.md`](docs/rattle-backend-plan.md) and ADR 0009; today the gate is
  the only Rattle-owned runtime decision.
- **Restart safety**: on daemon start, any turn or permission left open in a session log is
  closed as `connection_lost`, stale permission cards are resolved, torn trailing log lines are
  terminated before appending, and event `seq` continues monotonically from the highest
  persisted event. Session replay returns the full log so prompts are never dropped after a
  long turn. Declining a permission, a crash mid-turn, or closing a workspace leaves the UI and
  store consistent.
- **Product loop**: prompts appear in the transcript live and on reload; runs can be renamed
  (an explicit name survives engine title updates) and removed, and workspaces removed from the
  UI (with confirmation, cascading their run and fx logs); removals reach other open windows.
  A lesson can be recorded without an open run. Client-side file writes (`fs/write_text_file`)
  need an active turn and are recorded once in the turn receipt like tool edits; in ask mode
  they require Fleet approval (or a matching approved write in the turn), auto/full-access
  follow the session mode, and the path is re-checked when a pending card is approved.
- **Review, files and proof history**: approval cards and tool cards show the diff and expand to
  the full review preview (server-trimmed diffs stay marked and point to the Files sheet; large
  outputs and parameters expand on demand), and every finished turn leaves an inline proof card
  in the transcript that opens the full receipt sheet. The run header also shows a **Changes**
  trigger once files change; its sheet lists every changed file with the diffs Fleet showed when
  each edit was approved (shell writes are listed as shell changes). The workspace path in the run
  header opens a read-only files sheet (folders and a 512 KB text preview, binary-safe) confined
  to the workspace. Settings renders every config option the engine advertises (including
  reasoning effort), and typing `/` in the composer opens the engine's slash commands.
- **Honest proof**: the gate only counts a shell command as a check when it verifies the
  workspace (tests, build, lint, typecheck, a script, an assertion); read-only inspection
  (`cat`, `ls`, `git status`, `rg`), navigation and file-mutating commands are not checks.
  Shell commands that write files are recorded as `shell` edits, and a write that leaves an
  existing file byte-identical is not counted as an edit (a line-ending-only rewrite still is),
  and a failed shell command that may have written a file is recorded as a shell edit. A
  cancelled turn detaches from an engine that ignores `session/cancel` after a grace period
  (default 15 s, `FLEET_IDE_CANCEL_GRACE_MS`) and a pending permission left at turn end is
  cancelled instead of wedging the run. Switching viewed runs detaches the old engine only when
  it is idle, so a turn running in another window keeps going. Agent `fs/read_text_file`
  requests refuse secret workspace files (dotenv files, key stores including `.git`, and
  credential files, including secret-named symlinks) in addition to paths outside the workspace.
- **Attachments and search**: the composer accepts up to 4 PNG/JPEG/WebP/GIF images (4 MB
  each) from the paperclip, paste or drag-and-drop; they are sent as ACP image blocks, shown in the user
  message and replay after reload. The server validates mime type, base64 shape and size
  (session POST bodies allow 24 MB for images). The run header's **Search** trigger searches
  transcript messages, plans, notices, tool output and proofs; the Files sheet has workspace
  content search (case-insensitive, skips hidden/secret/binary/large files and common build
  folders including their symlinked targets, bounded to 80 matches / 1500 files / 20,000 entries
  / 5 per file; the truncation note appears only when matches or files were actually left out).
- **Recovery and shell honesty**: a tool step still pending or in progress when its turn ends,
  the engine connection exits or closes, a cancel grace detaches the engine, or a daemon restart
  recovers an interrupted run becomes a failed step with a clear reason instead of a stuck
  "Running" card; receipts and verdicts are unchanged. Re-clicking the active run or reconnecting
  keeps its composer draft and attached images. A finished proof for a background run shows a
  toast with its verdict and an **Open run** action. On phones and narrow tablets the sessions sheet closes
  after choosing a run or action. Overlays use the flat `--scrim` token with no blur.
- **Setup and connection honesty**: if fx is not found, state/health report fx.ready: false and the
  start plate and sidebar say how to install and log in before any run is attempted. The folder browser
  also accepts a typed absolute path (/… or ~/…) for workspaces outside the home subtree. Composer
  drafts are kept per run (text typed for one run never appears in another run's composer), and losing
  the daemon connection mid-session shows a persistent reconnecting banner with the composer blocked
  until it reconnects.
- **Undo snapshots**: before an edit tool (whose pre-edit preview is observed while the tool is
  still pending) or `fs/write_text_file` changes a file, the engine saves the previous raw bytes
  (base64 internally, so binary files restore byte-for-byte; files up to 2 MB only) under
  `~/.local/share/fleet-ide/snapshots/<session>/`. The Changes sheet lists snapshots for each
  file with a confirmation step and restores them through `/api/sessions/:id/snapshots`
  (confined, refuses secret paths, directories and paths that are or contain symlinks; restoring
  a file that did not exist deletes it; shell writes are not individually restorable). Removing
  a run removes its snapshots.
- **Long-run logs**: event log appends cache the expected size+mtime so healthy writes skip the
  torn-line read (a same-size external rewrite still triggers it), replay coalesces consecutive
  streamed deltas and repeated tool updates, and a session log over 256 KB with at least 200
  mergeable events is compacted atomically when a turn ends, preserving `seq` and final
  transcript state without rewriting image-heavy logs for a few deltas.
- **Idle engines**: an idle fx child is closed after 15 minutes (override with
  `FLEET_IDE_IDLE_MS`; 0 disables) once no turn, permission or engine call is in flight, and the
  next prompt resumes the same session, so open windows do not hold one engine process per idle
  run. Detaching never calls fx `session/close`; if fx no longer has a saved session (for
  example a run that never finished a turn), the next prompt starts a fresh engine context and a
  run with earlier turns gets a warning notice.

## Quick start

```sh
npm --prefix web ci           # web dependencies (the server itself has none)
npm run build                 # build the screen to web/dist (the daemon 404s without it)
./scripts/install-local.sh    # symlink the launcher and desktop entry (no root, no services)
fleet-ide                     # open the native window; starts the daemon if it is not running
fleet-ide serve               # start only the daemon and print the URL
fleet-ide status              # health JSON
fleet-ide stop                # stop the local daemon
```

Open `http://127.0.0.1:4780/` in any browser for the same screen.

Requirements: Node 26 (see `.nvmrc`/`engines`; the server runs TypeScript directly with type
stripping, so tests/typecheck/build/roles/e2e run with no other services), Python 3 with
PyGObject and WebKit2GTK 4.1 for the native window only, and `fx` 0.0.21 on `PATH` logged in
(`fx login codex` on the author's machine; no API key lives in this repo) to run real agent
turns. `fx` is started by the daemon as `fx acp --permission-mode ask`. Without `fx`, the
daemon, tests and browser suite still run (the suite uses a fake `fx`).

## What a run does

1. Pick a workspace folder in the start plate (or add one from the sidebar). Fleet keeps one
   project record per folder.
2. Start a run and give Fleet a goal. The engine opens an `fx acp` child process over stdio and
   sends the Fleet Method kernel as system prompt, followed by the vault's decisions and lessons.
3. While Fleet works, the right rail shows context use, proof details, the seven method steps and
   available skills. Tool calls stream into the center transcript with diffs and raw payloads;
   open the workspace path to browse the folder, search its contents and preview files
   read-only. Attach images with the paperclip, paste or drag-and-drop into the composer; open **Search**
   in the header to find text anywhere in the run.
4. Before writing or running a shell command, Fleet asks through a permission card. The card shows
   the path, command, working folder and diff; long diffs expand to the review preview (and say
   when the server trimmed them). Nothing is edited or executed until you choose an option.
5. Your prompt stays in the transcript (live and after reload). When a turn ends, the engine
   builds a receipt from the edits and checks it saw (including files written through the
   client file API and shell commands that write files). A check is a verification command (test,
   build, lint, typecheck, script or assertion); read-only inspection such as `cat`, `ls` or
   `git status` is not a check, and a no-op write is not an edit. The gate classifies the receipt
   as `VERIFIED`, `NEEDS_CHECK`, `FAILED` or `NO_CHANGES`. Each turn keeps its own inline proof
   card in the transcript (open it for the checks, edits and raw receipt); the run header and
   right rail track the latest verdict and its source (`rattle` or `ts`, shown as mirror in the
   UI). The header's Changes trigger opens the run's changed files with their diffs.
6. Record a lesson (sidebar menu or command palette, with or without an open run) to append a
   durable note for later runs. Typing `/` in the composer lists the engine's slash commands
   (`/compact`, `/rename` and anything else the engine advertises).

## Architecture

| Path | Role |
| --- | --- |
| `server/src/acp.ts` | Small JSON-RPC 2.0 ACP client for an `fx acp` child process (newline-delimited JSON over stdio). |
| `server/src/engine.ts` | Session runtime: spawns/attaches the engine, streams ACP events as Fleet events, handles prompts, steer/cancel, permissions, config, compact, receipts and idle runtime eviction. |
| `server/src/gate.ts` | Receipt formatter/parser, the TypeScript mirror classifier, and the bridge to `core/build/fleet-gate`. Resolves the core path with `import.meta.dirname`. |
| `server/src/tools.ts` | Pure tool helpers: mutation/execute classification, exit-code/status extraction, permission-option decisions and capability sanitising. |
| `server/src/method.ts` | Always-on Fleet Method kernel (12 rules) and the seven step labels, plus vault memory. |
| `server/src/fleet.ts` | Reads shared skills from `~/.agents/skills`, appends lessons to the vault, invokes the vault helper. |
| `server/src/store.ts` | JSON store under `~/.local/share/fleet-ide/` for projects, sessions and event logs. |
| `server/src/server.ts` | Loopback HTTP server: static `web/dist`, JSON API (including `POST /api/lessons`, confined workspace files/search routes, snapshots list/restore and image prompt validation), SSE stream, Host/Origin checks, JSON content-type guard on mutations and 400s for malformed paths. |
| `server/src/search.ts` | Bounded workspace text search (hidden/secret/binary/large files and build folders skipped). |
| `server/src/diff.ts` | Edit previews for approval/tool cards (same-bytes detection, trimmed-diff marking). |
| `server/src/util.ts` | Path confinement (`resolveWithin`), secret-path guards shared by reads, writes, previews, search and snapshots. |
| `server/src/buildPage.ts` | Plain-language instructions served at `/` when `web/dist` has not been built yet. |
| `server/src/types.ts` / `server/src/main.ts` | Shared Fleet event/record types; daemon entrypoint. |
| `web/` | React 19 + Vite + Tailwind 4 screen: `@assistant-ui/react` runtime, adapted AI Elements, per-turn proof cards, workspace files sheet, slash command menu, and house libraries (Motion Primitives, COSS UI, Cult UI, Kibo UI, Tremor, Vaul, Sonner, Motion). |
| `web/scripts/` | House gates: `render-check.mjs`, `role-coverage.mjs`, `product-rules.mjs`, and the full-stack browser suite `e2e.mjs`. |
| `shell/fleet_ide_window.py` | Minimal GTK3 + WebKit2GTK 4.1 window opening the local page; timing with `FLEET_IDE_TRACE=1`. |
| `bin/fleet-ide` | Launcher: ensures the daemon is up, then execs the native window. |
| `core/rattle/src/main.rt` | Gate core in Rattle (Rust dialect): parses the receipt file and prints the verdict + summary. Source contract and trust limits: [`core/rattle/README.md`](core/rattle/README.md). |
| `core/build/fleet-gate` | Bazel-proved gate binary used by the server (git-ignored, rebuilt with `npm run core:prove`; `fleet-gate.theorem` holds its verdict theorem artifact). |
| `core/rattle-build/` | Bundled bootstrapped Rattle compiler, standard-library artifacts and licences (git-ignored). |
| `scripts/build-rattle-core.sh` | Rebuilds the unproved CLI core from the bundled compiler and artifacts. |
| `scripts/build-rattle-core-proved.sh` | Bazel proof build of `core/build/fleet-gate` from Rattle upstream source + bootstrapped compiler/AnTT. |
| `scripts/seed-demo.py` | Seeds a workspace and a verified demo run through the live API. |
| `scripts/install-local.sh` | Installs the launcher, desktop entry and icon for the current user. |

### Local data and privacy

- State, session logs and receipts live under `~/.local/share/fleet-ide/`. A corrupt `state.json`
  is moved aside as `state.json.corrupt-<timestamp>` instead of being overwritten; removing a
  workspace removes its runs and run logs.
- The HTTP server binds to `127.0.0.1` only, requires a loopback `Host`/`Origin`, and requires
  `Content-Type: application/json` for mutations. No remote assets are served.
- Workspace file previews resolve through the same confinement as agent file writes (symlinked
  ancestors and symlink escapes are rejected); hidden entries and secret files are never listed
  or previewed (requested or resolved hidden/secret paths are rejected, including through
  symlinks), and files are capped at a 512 KB text preview with binary detection.
- The engine's client `fs/read_text_file` route stays inside the workspace and refuses secret
  files (dotenv names, key folders, key/credential extensions and credential filenames). Fleet
  advertises only the ACP client capabilities it implements (file read/write).
- Prompt images live in the session event log and snapshots under the same data folder; both
  are local-only. Workspace search and edit previews/snapshots skip secret files.
- No secrets are stored here. `fx` keeps its own login; Fleet never reads credential files.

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

`VERIFIED` means at least one edit happened and a passing check ran after the last edit.
`NEEDS_CHECK` means edits happened with no check after the last edit (or checks only before it).
`FAILED` means the last check after the final edit failed. `NO_CHANGES` means no edits were
recorded. The Rattle core (`core/rattle/src/main.rt`) and TypeScript mirror (`server/src/gate.ts`)
must agree on the verdict; the server falls back to the mirror if the core is missing or returns
an invalid verdict. The planned Rattle backend boundaries and migration phases are in
[`docs/rattle-backend-plan.md`](docs/rattle-backend-plan.md) (ADR 0009).

## Verify

```sh
npm test                    # node --test (155 tests; Rattle parity runs when the proved core is built, skips honestly when it is not)
npm run typecheck           # web + server TypeScript
npm run build               # vite production build to web/dist
npm run core:build          # author machine only: needs the bundled compiler in core/rattle-build/ (not shipped); fresh clones use the TS mirror
npm run core:prove          # author machine only: needs Rattle upstream source (RATTLE_SRC) + Bazel 9; fresh clones use the TS mirror
npm run e2e                 # build + isolated daemon with fake fx + Chromium full user path
npm run seed                # create a fresh demo run through the live API
npm run roles               # house role coverage
npm run gate                # render-check against http://127.0.0.1:4780/
```

`npm run gate` needs the daemon running with the seeded demo state; it writes screenshots to
`web/.shots/`. The first-shot questions for this screen are in `web/JOB.md`; library use is
recorded in `web/ROLE-COVERAGE.md`.

## Ownership and licences

Fleet IDE is licensed under the MIT License (see `LICENSE` and `NOTICE`); see
[ADR 0006](docs/adr/0006-publication-and-licence.md) for the publication decision. Third-party code:

- **Rattle** (`anthropics/rattle`) — Apache-2.0. The bootstrapped compiler, standard-library
  artifacts and licence notices are bundled in `core/rattle-build/` on the author's machine
  (git-ignored, not shipped); `npm run core:prove` rebuilds the proved core from a local
  checkout of the Rattle upstream source.
- **fx** (`vercel-labs/fx` 0.0.21) — Apache-2.0, an external engine invoked as a child process.
- **@assistant-ui/react** 0.15.42 — MIT; **AI Elements** (`vercel/ai-elements`) — Apache-2.0
  (adapted parts, `web/THIRD-PARTY-LICENSES/`).
- **Motion Primitives**, **COSS UI**, **Cult UI**, **Kibo UI**, **Vaul**, **Sonner**, **Motion** —
  MIT; **Tremor** — Apache-2.0; **Lucide** — ISC. Lock details are in `web/STACK.lock.md`.
- **unslop** skill by Damir Sokolovsky (`heydamir/unslop`) — CC BY 4.0, installed at
  `~/.agents/skills/unslop`; used to audit this screen.
