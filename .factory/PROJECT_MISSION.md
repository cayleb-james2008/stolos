# Project mission

Stolos (Fleet IDE) is a local-first workspace where a coding agent does real work on your files,
asks before it changes them, and leaves a checked record of every turn.

## What it is for

- Let one developer drive an agent (`fx` over ACP) in a real folder from a focused desktop
  workspace on `127.0.0.1:4780`.
- Make approval and proof visible in the same place as the conversation: permission cards before
  file writes or shell commands, and a turn proof that shows which edits happened and which check
  ran after the last edit.
- Keep state on this machine only: one data folder (`~/.local/share/fleet-ide/`), loopback
  HTTP/SSE, no accounts, no remote assets, no database.

## Who it is for

- **Primary:** Cayleb, the owner, using it on Linux with `fx` logged in and a local vault.
- **Secondary:** developers who want a small, inspectable agent workspace whose UI and backend
  stay honest about what ran and what was verified. It is single-user and single-machine by
  design; it is not a hosted or multi-tenant service.

## Product principles

1. **Honest proof.** `VERIFIED` requires a check that passed after the last edit. A missing,
   failed or incomplete check is shown as `NEEDS_CHECK` or `FAILED`, never hidden.
2. **Approval before action.** The engine asks; the user decides from offered options; fallbacks
   fail closed.
3. **Local first.** Loopback only, user data in one folder, secret files refused, paths confined.
4. **Rattle for pure kernels.** Backend/domain decisions move to Rattle where it is supported,
   with a TypeScript mirror, parity tests and honest source labels. Rattle is a research preview,
   not production ready; it is never silently swapped out.
5. **Kairos look.** Flat Night Press / Day Press themes (docs naming; UI label question is open
   as D-13) with restrained signal accents, owned by the owner and kept stable.
6. **Small and true.** Every claim in the README, docs and UI matches the code today.

## Non-goals

- Hosted service, multi-user accounts, cloud sync, database, remote asset loading.
- Model hosting: the engine is external (`fx`), and its login belongs to `fx`.
- A general agent framework: one focused IDE with recorded proof and methods.
- Claiming a Rattle theorem covers the compiler, checker or unproved stdlib modules.
