# Stolos

[![CI](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml/badge.svg)](https://github.com/cayleb-james2008/stolos/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/cayleb-james2008/stolos)](https://github.com/cayleb-james2008/stolos/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Stolos (the app also calls itself Fleet IDE) is a small coding app that runs on your own computer.
You pick a folder and say what you want. One main agent does it inside a sealed box, can hand parts
to helpers you watch in the side panel, and ends every job with one line that says what was really
checked.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/run-dark.png">
  <img src="docs/images/run-light.png" alt="A job in Stolos: the request in the chat, three helpers with their pixel avatars and what each is doing, and the side panel with the steps of the plan" width="100%">
</picture>

<sub>All pictures show example data.</sub>

## What it does

- **It works without asking.** In the default mode the agent reads, edits, installs and runs tests
  without a question, because the box only lets it change the folder you picked. When a job needs
  something outside (a push, a restart, another folder) you get one card with the exact command.
- **It shows what changed.** Stolos keeps private snapshots of the files before and after each
  request. The list of changes, the diffs and Undo come from those, whatever command made the change.
  Undo leaves alone what you changed afterwards. A file you edit yourself while the agent is working
  counts as part of that request.
- **"Done and checked" means something.** It appears only when a check (tests, types, lint, build)
  passed on exactly the final files. If the check fails, Stolos runs it on the files from before too,
  so you know whether your change broke it.
- **The models you already pay for.** Claude Code, OpenCode, Codex, Gemini CLI, Pi and `fx` run inside
  the same box. `Ctrl+'` changes the model and how hard it thinks, also in the middle of a job, and
  says when one of your plans is running low.
- **One chat, two screens.** With OpenCode on the computer, your chats there are in Stolos too, and a run you start in
  Stolos is a chat in OpenCode: the same words, questions, helpers and names on both, as they happen. Begin in one and go on
  in the other. Stolos starts what it needs of OpenCode itself, without its window. A [panel for
  OpenCode](INSTALL.md#5-with-opencode) shows there what Stolos's side shows. These chats run by OpenCode's own permissions, not
  in the box, and have no Undo or result line.
- **It finds the project.** Type with no folder open and the job goes to the project your words mean,
  by the names in your notes. [Fleet](https://github.com/cayleb-james2008/fleet) reads the same notes.
- **Every job works in your project folder.** A second one in the same folder starts at once and sees what
  the first has written; the chat says which run works there too.
- **It remembers.** Your notes are plain Markdown files. Stolos searches them, your skills and earlier
  runs, and hands a job what fits. What it learned from a mistake is listed, and one click undoes it.
- **A calm screen.** Runs on the left, the chat in the middle, one side on the right. It shows what goes on: who works,
  what each does now, the latest pictures, how far it is, the last check and what is left of your plans. Its other tabs are
  what changed, your files, a preview, a terminal, and what Stolos remembers. The keys are OpenCode's where a browser window
  allows it, and `Ctrl+K` lists them all.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/answer-dark.png">
  <img src="docs/images/answer-light.png" alt="An answer in Stolos with a bar chart of where the time goes and three options to click, one of them recommended" width="100%">
</picture>

## Install

You need Linux, [Node 26](https://nodejs.org), `git`, `curl`, `bubblewrap` and `passt` (for the box),
the [`fx`](https://github.com/vercel-labs/fx) engine 0.0.21 on your `PATH`, and Chromium, Chrome,
Brave or Edge for the window (any other browser works as a tab).

```sh
git clone https://github.com/cayleb-james2008/stolos.git
cd stolos
npm --prefix web ci && npm run build && ./scripts/install-local.sh
fleet-ide
```

`fleet-ide` starts the persistent daemon (`packaging/fleet-ide.service` via `./scripts/install-local.sh`) if it is not running and opens its window. `fleet-ide status` and
`fleet-ide stop` do what they say. The long version, also for a coding agent that installs it for
you, is in [INSTALL.md](INSTALL.md).

Then pick a model. With [Claude Code](https://claude.com/claude-code) installed and signed in, your
Claude models are already there and run on your Claude plan. ChatGPT works through your `fx` sign-in.
For OpenCode Go, OpenRouter or NVIDIA NIM paste a key in Settings (or set `OPENCODE_API_KEY`,
`OPENROUTER_API_KEY`, or `NVIDIA_API_KEY`/`NGC_API_KEY`); it goes to your system keyring and never
enters the box.

## Use

1. Add a folder and type what you want, in your own words. `/` lists your skills and your commands, and
   `@` finds a file of the project by name and puts its path in (never a secret or a file Git ignores). An
   order you begin with `/NAME` stays in force on later messages, also after a summary, until you say
   "normal mode" or "stop NAME".
2. Watch, or do something else. What you type while it works is passed on to it, and says "Waiting" until
   the agent has taken it in; while it has not left for the agent yet you can take it back. Stop stands
   beside Send for as long as it works, and what still waits then is sent on by itself as your next
   message. If a question waits, what you send is your answer to it, or you can skip it. Start a message
   with "to NAME:" and it is handed to that helper, also one that has finished. While no Stolos window is in
   front, a desktop notification says that a run has finished, asks you something or stopped with an error
   (only its title; Settings switches it off).
3. Read the result line. Open the changes, see the check's output, or undo the whole thing. `Ctrl K`
   finds any run.

Under the message box you choose the model and how much freedom it gets:

| | |
| --- | --- |
| **Auto** | Works in the project on its own and asks before anything outside it. |
| **Ask first** | Also asks before each change and command. |
| **Whole computer** | No box. It can change anything you can. |

## What it can touch

The agent can change the folder you picked and nothing else, unless the chat lives in OpenCode: there it can do what
OpenCode lets it. It can read your usual folders, with
files that look like secrets hidden, and it can use the internet. That last part matters: what it can
read, it could send. [SECURITY.md](SECURITY.md) lists what is hidden and what is not protected. Read
it before you point Stolos at something sensitive.

The app listens on `127.0.0.1` only and has no accounts and no telemetry. Your request and the files
the agent reads go to the model service you chose.

## Limits

- Linux only, one user, one computer.
- Every job works in the project folder itself. Two jobs in one folder run side by side: each says so once, and
  neither can be undone, because Stolos cannot tell whose change is whose.
- A passing check is as good as your tests. Stolos cannot know what they do not cover.
- The rule that picks the result word is a small program written in Rattle, a research preview. A
  fresh clone uses the same rule in TypeScript until you build it: [docs/rattle.md](docs/rattle.md).

## More

[How it works](docs/architecture.md) · [Words](GLOSSARY.md) · [Decisions](docs/adr/) ·
[Development](docs/development.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## License

MIT, see [LICENSE](LICENSE). Rattle and `fx` (Apache-2.0), Lucide (ISC) and the Geist fonts
(OFL 1.1) keep their own licences, listed in [NOTICE](NOTICE).
