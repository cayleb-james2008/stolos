# ADR 0001 — Local-first Agentic IDE on fx ACP with a Rattle-built proof gate

- Date: 2026-12-18
- Status: accepted; Rattle-built gate core delivered 2026-12-18; Bazel-proved core installed 2026-12-19 (see ADR 0005) (project folder: Desktop/Stolos)

## Context

The owner asked for a light, fast, always-on Agentic IDE beside the existing Fleet harness, using
the Rattle project for the gate core, sharing the Fleet Method, and staying local-first. An
Electron-class shell and a full OpenCode server were too heavy and duplicated the running Fleet
setup; the agent runtime also had to be a real tool-using engine, not a chat wrapper.

## Decision

- **Engine**: `fx` 0.0.21 in ACP mode over stdio (`fx acp --permission-mode ask`) with Codex
  subscription login. Every session is an ACP process; Fleet translates ACP updates into its own
  SSE events and keeps permissions explicit.
- **Server**: Node 26 running TypeScript directly (type stripping), loopback-only HTTP + SSE on
  `127.0.0.1:4780`, one JSON store and logs under `~/.local/share/fleet-ide/`. No build step for
  the server. Paths derive from `import.meta.dirname`, so moving the project folder is safe.
- **Screen**: React 19 + Vite + Tailwind 4 plus `@assistant-ui/react`'s external store runtime
  and adapted AI Elements parts, with the house library set for buttons, pills, dialogs,
  disclosure, charts, drawer, toasts and motion.
- **Method**: the Fleet Method kernel (12 rules) and seven steps are injected as the system
  prompt (`server/src/method.ts`), with memory loaded from the vault.
- **Gate**: receipts are formatted by the engine from observed edits and checks. The
  Rattle gate core at `core/build/fleet-gate` (source `core/rattle/src/main.rt`) decides them
  first and reports `source: "rattle"` with its hash; the TypeScript mirror in
  `server/src/gate.ts` remains the reference and falls back on any error. The 2026-12-19
  installed binary is a **Bazel-proved Rattle verdict** built by `npm run core:prove` through
  Rattle's `rattle_binary` rules (`@rattle//library/std`): binary sha256
  `5d251fdcd188703d9c82c76a32195aa662452ae25b52b5182a5b383f33be13ab`, theorem artifact
  `87cc3773008dcdb9e2d064418f49c69c22f4c75df87bb296e1b1cd09c07dbfec` (see ADR 0005). Rattle's
  README leaves the self-hosted compiler, AnTT checker implementation and explicitly unproved
  stdlib modules trusted, and the executable is not covered by a theorem; `server/test/gate-core.test.ts`
  checks verdict parity with the mirror rather than proving functional equivalence.
  `npm run core:build` still builds the earlier `--unproved` CLI core with the bundled
  bootstrapped compiler (compiler sha256 `f33002fbf311d44a0c1d4df229dbcbed5bdb06e401a992fb12f615fdc35747e0`);
  anything built that way is only "Rattle-built".
- **Window**: a GTK3 + WebKit2GTK 4.1 shell opens the local URL in a native window; `bin/fleet-ide`
  starts the daemon if needed and execs it. Measured on this machine: window shown in ~0.2–0.4 s,
  load finished in ~0.3–0.7 s, zero CPU jiffies over 4–5 s idle.

## Consequences

- The whole stack is inspectable and local; no Electron or remote web assets.
- The project lives in one folder on the Desktop (`~/Desktop/Stolos`) with its shell launcher and
  desktop entry installed under `~/.local/`.
- WebKitGTK still costs real memory (hundreds of MB resident for its web/network processes); the
  numbers are reported as measured rather than treated as a target met.
- The gate source is only as strong as the mirror unless the core matches it; the parity test
  and the visible `rattle` / `mirror` source label keep that honest. Proved-build scope and
  trusted base are recorded in ADR 0005.
