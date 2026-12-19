# ADR 0001 — Local-first Agentic IDE on fx ACP with a proof gate

- Date: 2026-12-18
- Status: accepted; Rattle gate core pending toolchain bootstrap

## Context

The owner asked for a light, fast, always-on Agentic IDE beside the existing Fleet harness, using
the Rattle project for a verified core, sharing the Fleet Method, and staying local-first. An
Electron-class shell and a full OpenCode server were too heavy and duplicated the running Fleet
setup; the agent runtime also had to be a real tool-using engine, not a chat wrapper.

## Decision

- **Engine**: `fx` 0.0.21 in ACP mode over stdio (`fx acp --permission-mode ask`) with Codex
  subscription login. Every session is an ACP process; Fleet translates ACP updates into its own
  SSE events and keeps permissions explicit.
- **Server**: Node 26 running TypeScript directly (type stripping), loopback-only HTTP + SSE on
  `127.0.0.1:4780`, one JSON store and logs under `~/.local/share/fleet-ide/`. No build step for
  the server.
- **Screen**: React 19 + Vite + Tailwind 4 plus `@assistant-ui/react`'s external store runtime
  and adapted AI Elements parts, with the house library set for buttons, pills, dialogs,
  disclosure, charts, drawer, toasts and motion.
- **Method**: the Fleet Method kernel (12 rules) and seven steps are injected as the system
  prompt (`server/src/method.ts`), with memory loaded from the vault.
- **Gate**: receipts are formatted by the engine from observed edits and checks. The TypeScript
  mirror classifies them now. The server prefers `core/build/fleet-gate` when it exists, reports
  the core hash, and falls back to the mirror on any error. The Rattle core is built from
  `anthropics/rattle` once bootstrap completes; nothing on screen calls the mirror "verified by
  Rattle".
- **Window**: a ~100-line GTK3 + WebKit2GTK 4.1 shell opens the local URL in a real native window;
  `bin/fleet-ide` starts the daemon if needed and execs it. Measured on this machine: window shown
  in ~0.3 s, DOM load finished in ~0.5 s, zero CPU jiffies over 5 s idle.

## Consequences

- The whole stack is inspectable and local; no Electron or remote web assets.
- WebKitGTK still costs real memory (hundreds of MB resident for its web/network processes); the
  numbers are reported as measured rather than treated as a target met.
- The proof gate is only as strong as the mirror until the Rattle core is linked; the source
  label is surfaced in the header, right rail and raw proof card so the claim is never implicit.
