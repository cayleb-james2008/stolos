# Fleet IDE

Location: ~/Desktop/Στόλος (Στόλος is the Greek word for fleet).

Fleet is a local-first Agentic IDE: a three-column desktop workspace where an agent runs a real
turn, asks for approval before touching files, and leaves a proof behind. It listens only on
`127.0.0.1:4780`, uses the Fleet Method on every turn, and stores everything in one data folder on
this machine.

The screen is the classic IDE shape: work and sessions on the left, the conversation in the
middle, and run telemetry (context, proof, method, skills) on the right. Two flat themes follow
the system by default: **Night Press** (graphite, dark) and **Day Press** (warm paper, light), both
using one ember accent and system fonts.

## Status (2026-12-18)

- **Running now**: the native window shell, the local daemon, the fx ACP agent engine, the Fleet
  Method system prompt, permission cards, the three-column screen, and the proof gate.
- **Proof gate**: the TypeScript mirror decides receipts today and is labelled `mirror` in the
  screen. The header, right rail and chat proof card report which source decided the run.
- **Rattle core**: the upstream bootstrap (`anthropics/rattle`, Apache-2.0) is compiling on this
  machine in the background. It takes roughly 4–6 hours on 12 cores. `core/build/fleet-gate` does
  not exist yet, so the server falls back to the mirror. When that binary is built, the server
  calls it first and reports `source: "rattle"` with its core hash. Until then no gate in Fleet
  claims to be Rattle-verified.

## Quick start

```sh
./scripts/install-local.sh    # symlink the launcher and desktop entry (no root, no services)
fleet-ide                     # open the native window; starts the daemon if it is not running
fleet-ide serve               # start only the daemon and print the URL
fleet-ide status              # health JSON
fleet-ide stop                # stop the local daemon
```

Open `http://127.0.0.1:4780/` in any browser for the same screen.

Requirements on this machine: Node 26 (runs the TypeScript server directly with type stripping),
Python 3 with PyGObject and WebKit2GTK 4.1 for the native window, and `fx` 0.0.21 at
`~/.local/bin/fx`, logged in with `fx login codex` (the Codex subscription route; no API key lives
in this repo). `fx` is started by the daemon as `fx acp --permission-mode ask`.

## What a run does

1. Pick a workspace folder in the start plate (or add one from the sidebar). Fleet keeps one
   project record per folder.
2. Start a run and give Fleet a goal. The engine opens an `fx acp` child process over stdio and
   sends the Fleet Method kernel as system prompt, followed by the vault's decisions and lessons.
3. While Fleet works, the right rail shows context use, proof details, the seven method steps and
   available skills. Tool calls stream into the center transcript with diffs and raw payloads.
4. Before writing or running a shell command, Fleet asks through a permission card. Nothing is
   edited or executed until you choose an option.
5. When a turn ends, the engine builds a receipt from the edits and checks it saw. The gate
   classifies the last check after the final edit as `VERIFIED`, `NEEDS_CHECK`, `FAILED` or
   `NO_CHANGES`. The verdict stamp and raw receipt are visible in the chat proof card and the
   right rail.
6. Record a lesson (sidebar menu or command palette) to append a durable note for later runs.

## Architecture

| Path | Role |
| --- | --- |
| `server/src/acp.ts` | Small JSON-RPC 2.0 ACP client for an `fx acp` child process (newline-delimited JSON over stdio). |
| `server/src/engine.ts` | Session runtime: spawns/attaches the engine, streams ACP events as Fleet events, handles prompts, steer/cancel, permissions, config, compact and receipts. |
| `server/src/gate.ts` | Receipt formatter/parser, the TypeScript mirror classifier, and the bridge to `core/build/fleet-gate` when present. |
| `server/src/method.ts` | The always-on Fleet Method kernel (12 rules) and the seven step labels shown in the UI, plus vault memory loading. |
| `server/src/fleet.ts` | Reads shared skills from `~/.agents/skills`, appends lessons to the vault, and invokes the vault's helper. |
| `server/src/store.ts` | JSON store under `~/.local/share/fleet-ide/` for projects, sessions and event logs. |
| `server/src/server.ts` | Loopback HTTP server: static `web/dist`, JSON API, SSE stream, Host/Origin checks and JSON content-type guard on mutations. |
| `web/` | React 19 + Vite + Tailwind 4 screen. `@assistant-ui/react` external-store runtime, adapted AI Elements parts, and the house libraries (Motion Primitives, COSS UI, Cult UI, Kibo UI, Tremor, Vaul, Sonner, Motion). |
| `web/scripts/` | House gates: `render-check.mjs` (product spine, first fold, spacing, contrast, focus, reduced motion, screenshots), `role-coverage.mjs`, `product-rules.mjs`. |
| `shell/fleet_ide_window.py` | Minimal GTK3 + WebKit2GTK 4.1 window that opens the local page; tracks startup timing with `FLEET_IDE_TRACE=1`. |
| `bin/fleet-ide` | Launcher: ensures the daemon is up, then execs the native window. |
| `scripts/seed-demo.py` | Seeds a fresh workspace and a verified demo run through the live API (used by the gates and for review). |
| `scripts/install-local.sh` | Installs the launcher, desktop entry and icon for the current user. |

### Local data and privacy

- State, session logs and receipts live under `~/.local/share/fleet-ide/`.
- The HTTP server binds to `127.0.0.1` only, requires a loopback `Host`/`Origin`, and requires
  `Content-Type: application/json` for mutations. It serves no remote assets; fonts are local or
  system fonts.
- No secrets are stored here. `fx` keeps its own login; Fleet never reads environment files or
  credential stores.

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
`NEEDS_CHECK` means edits happened with no check after the last edit. `FAILED` means the last
check after the final edit failed. `NO_CHANGES` means no edits were recorded. The TypeScript
mirror in `server/src/gate.ts` is the executable reference; a Rattle core must produce the same
verdict for the same receipt.

## Verify

```sh
npm test                    # node --test on the server modules (22 tests)
npm run typecheck           # web + server TypeScript
npm run build               # vite production build to web/dist
npm run seed                # create the demo project/run through the live API
npm run roles               # house role coverage
npm run gate                # render-check against http://127.0.0.1:4780/
```

`render-check` needs the daemon running with the seeded demo state; it writes screenshots to
`web/.shots/`. The first-shot questions for this screen are in `web/JOB.md`, and
`web/ROLE-COVERAGE.md` records how the house libraries are used.

## Ownership and licences

Fleet IDE is Cayleb's private project. Third-party code is recorded here so the licence terms
travel with it:

- **Rattle** (`anthropics/rattle`) — Apache-2.0. Bootstrap source is kept in
  `~/Work/scratch/rattle-src`; not redistributed in this repo.
- **fx** (`vercel-labs/fx` 0.0.21) — Apache-2.0. Installed at `~/.local/bin/fx`.
- **@assistant-ui/react** 0.15.42 — MIT; **AI Elements** (`vercel/ai-elements`) — Apache-2.0
  (adapted parts, see `web/THIRD-PARTY-LICENSES/ai-elements-LICENSE.txt`).
- **Motion Primitives**, **COSS UI**, **Cult UI**, **Kibo UI**, **Vaul**, **Sonner**, **Motion** —
  MIT; **Tremor** — Apache-2.0; **Lucide** — ISC. Full lock details are in `web/STACK.lock.md`.
- **unslop** skill by Damir Sokolovsky (`heydamir/unslop`) — CC BY 4.0. Installed for the
  owner's agents in `~/.agents/skills/unslop`; used to audit this screen.
