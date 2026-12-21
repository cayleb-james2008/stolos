# Stolos

[![CI](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml/badge.svg)](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/cayleb-james2008/stolos)](https://github.com/cayleb-james2008/stolos/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](#license)
&nbsp;·&nbsp; [install guide](INSTALL.md) &nbsp;·&nbsp; [changelog](CHANGELOG.md) &nbsp;·&nbsp; [decisions](docs/adr/) &nbsp;·&nbsp; [Rattle backend plan](docs/rattle-backend-plan.md) &nbsp;·&nbsp; [releases](https://github.com/cayleb-james2008/stolos/releases)

Stolos (Fleet IDE) is a local-first coding workspace. It runs an AI agent on one folder on your
machine, asks before file edits, and shows proof after every turn. The agent is called **Fleet**.
Stolos listens only on `127.0.0.1:4780` and keeps its data in one local folder.

## Install and start

Requirements: Linux, Node 26, `curl` (for `install-local.sh` and the launcher),
[`fx`](https://github.com/vercel-labs/fx) 0.0.21 on `PATH` and logged in to run real agent turns.
Stolos checks that the `fx` binary exists and is executable; login belongs to `fx` itself. If you
are not logged in, a run fails with the `fx` login error. Python 3 with PyGObject and WebKit2GTK
4.1 is needed only for the native window. Without `fx`, the daemon, tests and browser suite
still run.

```sh
git clone https://github.com/cayleb-james2008/stolos.git
cd stolos
npm --prefix web ci && npm run build && ./scripts/install-local.sh
fleet-ide
```

`fleet-ide` opens the native window and starts the daemon if needed. You can also open
`http://127.0.0.1:4780/` in a browser. Use `fleet-ide serve`, `fleet-ide status` and
`fleet-ide stop` to manage the daemon.

If you use a coding agent, send it this prompt instead and it will follow [INSTALL.md](INSTALL.md):

```text
Install Stolos (Fleet IDE) from https://github.com/cayleb-james2008/stolos
```

## Use Stolos

1. **Open a folder.** Start `fleet-ide` or open `http://127.0.0.1:4780/`. Pick a folder as the
   workspace. Stolos keeps one project record per folder.
2. **Ask for a change.** Start a run and give Fleet a goal. Stolos starts
   `fx acp --permission-mode ask` for the run and applies the run's saved permission mode
   itself, so every step is gated and recorded in one place. New runs start in Auto. The Fleet
   Method prompt and your vault notes guide the agent.
3. **Approve or run free.** A permission card shows the path, command, working folder and diff.
   Ask asks before edits and one-way steps. Auto runs edits, checks and snapshot-backed shell
   writes on its own, and asks only before one-way steps. Full access never stops to ask; it
   records each step's tier in the receipt and keeps undo where it can snapshot. The composer
   and card show the run's mode. Choose **Allow once** or approve the covered actions for the
   rest of the turn.
4. **Read the result.** Each turn ends with a plain-text **proof receipt** and a verdict from the
   **gate**: `VERIFIED`, `NEEDS_CHECK`, `FAILED`, `CHECK_PASSED`, `CHECK_FAILED` or `NO_CHANGES`.
   The inline proof card opens the full receipt. You can undo a whole turn. Each turn that
   changed workspace files shows **Undo this turn** on the turn, with the number of files it will
   restore. Files the app cannot restore, such as a file deleted outside the workspace, a file
   changed outside the app, or a file too large to snapshot, are named as not restored; a partial
   undo never reads as fully undone.

## Screenshots

System is the default and follows your desktop scheme. Day Press is the light theme; Night
Press is the dark one.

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

These screenshots come from a local demo run in the fake engine used by the tests. They show the
real interface and themes; no private paths or folders are included. The capture machine had
the locally proved Rattle kernels built, so the proof area says Rattle core; a fresh clone uses
the TypeScript mirrors until you build them.

## What else it does

- **Changes.** The **Changes** sheet lists every changed file and restores a file snapshot.
  Shell commands that write files appear as `shell` changes with no diff preview.
- **Done contract.** On a non-trivial edit task the agent can agree one to three observable
  criteria with exact checks or artifacts before its first edit, and the proof shows the
  baseline and evidence.
- **Files, search and attachments.** The workspace browser has a read-only text preview and
  content search. Search covers the current run or all runs. Up to 4 images can be attached to a
  prompt.
- **Method and memory.** Every run starts with the Fleet Method prompt and the vault notes at
  the configured path. New runs also get a short summary of the last three runs in the folder.
- **Recovery.** Interrupted turns and tool steps close as failed with a reason, and long session
  logs are compacted for replay.

Full detail is in [Features](docs/features.md) and [Architecture](docs/architecture.md).

## Limits and notes

- **Rattle is a research preview.** It is not production ready, is not maintained or security
  audited, and its proved kernels target x86-64 Linux. Moving more backend logic into Rattle is
  planned, not done. See [Rattle backend](docs/rattle.md) and the
  [Rattle backend plan](docs/rattle-backend-plan.md).
- **Linux only today.** The native window needs GTK3 and WebKit2GTK 4.1; without them, use the
  browser page.
- **Real turns need `fx`.** Stolos does not vendor the engine. Stolos checks that the `fx`
  binary exists and is executable; login belongs to `fx` itself. If you are not logged in, a run
  fails with the `fx` login error.
- **Solo runs.** Stolos runs one agent per run and does not create subagents.
- **ACP support.** Stolos implements three inbound ACP methods:
  `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound
  requests get a method-not-implemented error. Unknown `session/update` variants show one
  visible notice per variant in a run episode, naming the variant, instead of being dropped
  silently.
- **Vault memory is optional.** Fleet Method memory reads `decisions.md`, hand-editable prose
  `lessons.md` and the accepted lessons index `lessons.index.md` from the vault folder. The
  default is `~/Work/vault`. Set it in Settings → Method → Vault path (saved as the `vaultPath`
  setting) or with the `FLEET_IDE_VAULT` environment variable; the saved setting overrides the
  env var, which overrides the default. The vault folder is optional at the default path:
  missing files are omitted. A configured path that is missing, unreadable or unsafe fails the
  run with a visible error.
- **Single user, single machine.** Loopback only, by design. There are no accounts, cloud sync
  or collaboration.
- **What the verdict does not say.** `VERIFIED` means a recorded check command exited
  successfully after the last edit, or every done-contract criterion matched its baseline and
  passed after the last edit. It still does not prove the criteria cover every part of the
  user's request.

More detail is in [Roadmap and limits](docs/roadmap.md).

## Privacy and local data

The server binds to `127.0.0.1`, always requires a loopback `Host`, rejects an `Origin` header
when present if it is not loopback, and requires `Content-Type: application/json` for mutations.
No remote assets are served. State lives under `~/.local/share/fleet-ide/`. File access stays
inside the workspace and refuses secret files. See [Local data and privacy](docs/privacy.md) and
[SECURITY.md](SECURITY.md).

## Docs and development

- **Setup and use:** [INSTALL.md](INSTALL.md) · [GLOSSARY.md](GLOSSARY.md) ·
  [Features](docs/features.md)
- **Architecture:** [Architecture](docs/architecture.md) · [Rattle backend](docs/rattle.md) ·
  [Rattle backend plan](docs/rattle-backend-plan.md) · [Roadmap and limits](docs/roadmap.md)
- **Privacy and security:** [Local data and privacy](docs/privacy.md) · [SECURITY.md](SECURITY.md)
- **Development:** [Development](docs/development.md) · [CONTRIBUTING.md](CONTRIBUTING.md) ·
  [Contributing guide](docs/contributing.md) · [CODING_STANDARDS.md](CODING_STANDARDS.md) ·
  [AGENTS.md](AGENTS.md)
- **Design:** [docs/DESIGN.md](docs/DESIGN.md) · [ADRs](docs/adr/)
- **History and records:** [CHANGELOG.md](CHANGELOG.md) ·
  [releases](https://github.com/cayleb-james2008/stolos/releases) · [.factory/](.factory/)

CI runs the unit tests, typecheck, build, role coverage, a gitleaks secret scan, the browser
suite and the render check on pushes to `main` and on pull requests. `npm run smoke:fx` is
optional and local. It is never run in CI, skips cleanly when `fx` is missing, and does not touch
the daemon on `:4780`, `web/dist` or vault notes. Full commands are in
[Development](docs/development.md).

## License

MIT, see [LICENSE](LICENSE) and [NOTICE](NOTICE). Third-party parts keep their own licences:
Rattle and `fx` (Apache-2.0), `@assistant-ui/react` (MIT), adapted AI Elements and Tremor parts
(Apache-2.0, in `web/THIRD-PARTY-LICENSES/`), Motion Primitives, COSS UI, Cult UI, Kibo UI, Vaul,
Sonner and Motion (MIT), Lucide (ISC) and the Geist fonts (OFL 1.1). Details are in `NOTICE` and
`web/STACK.lock.md`. The publication decision is
[ADR 0006](docs/adr/0006-publication-and-licence.md).
