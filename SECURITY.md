# Security

Stolos (also called Fleet IDE) runs an AI agent on your own computer. This page says what the agent can touch,
what is kept from it and where the protection stops. Read the gaps before you run it.

## What runs where

- **The app** listens on `127.0.0.1` only, refuses other host names, origins and cross-site requests, and takes
  changes only as JSON. It has no login: any program on your computer that can reach the port can drive it, and can
  answer its questions for you.
- **Previews** of project files and of HTML in a reply are sandboxed pages: they cannot use the app's API, and hidden
  and secret-named files are not served. A built page can load from the internet, but it cannot open windows or reach
  another plain-http service on your computer. HTML in a reply can load nothing.
- **A server on your computer** that you open in Preview (a dev server) runs in a frame as the page it is: its own
  origin, its own storage, no way into Stolos's API or window. It can do what it could do in a browser window of its
  own, except take over the Stolos window.
- **The agent** (`fx`, or your own Claude Code on a Claude model), its commands and the checks run in a sealed box:
  bubblewrap, with a private network from pasta. "Whole computer" mode and a computer where no box can start are the exceptions.
- **Model keys** you add stay outside the box, in your keyring or in a private file under
  `~/.local/share/fleet-ide/` (or in the daemon's own environment as `OPENCODE_API_KEY`,
  `OPENROUTER_API_KEY`, or `NVIDIA_API_KEY`/`NGC_API_KEY`, never copied into the box). The box gets a token for one run, which works only for the model service that run is
  using. While the run is open, the token can be seen in the computer's process list.
- **Leaving the box:** the agent can ask to run one command outside. It runs once, after your yes to that exact
  text, with your full rights. A script that command calls may have been written by the agent.
- **Chats that live in OpenCode** run in OpenCode on your computer, not in the box. What they may do is what OpenCode's own
  permissions say, also when you type in Stolos, and as the app has no login, what can reach Stolos can reach them. Stolos
  reads the address and password of OpenCode's server from the file OpenCode keeps them in and sends them to this computer
  only. `STOLOS_OPENCODE_SERVICE=off` switches this off.
- **The terminal in the side** is in the box when the chat has the folder of a project. In a chat of your home folder it is a
  plain shell with your full rights, as in any terminal window, and says so. Only what you type there runs in it; no agent can
  type into it. As the app has no login, what can reach Stolos can use it too.
- **Connected tools:** the MCP servers you set up in OpenCode (your browser, Blender, Fleet) run on your computer,
  outside the box, with your rights. They are programs you installed and Stolos does not check what they do. A run
  asks you at the first use, once per run, and you can set each one to Ask, Always or Off in Settings; a server a
  project brings along (`.mcp.json`) is not used. Servers that keep a key in a file are not read.

| Mode | Box | Asks you |
|---|---|---|
| Auto | yes | only to leave the box |
| Ask first | yes | before edits and commands |
| Whole computer | no | only for a command it asks to run outside; it can change anything you can |

## Inside the box

- **Reads:** the system, your tool folders and git settings (including Python packages installed for your user in
  `~/.local/lib/pythonX.Y`), and, read-only, Desktop, Documents, Downloads, Music,
  Pictures, Videos, your notes folder and the folders holding your other projects. The rest of your home folder is
  not there.
- **Writes:** the project folder (your real disk) and a `/tmp` of the run's own. Git hooks and git settings are
  locked. The agent's other writes fail or are thrown away.
- **Checks** run without asking. So that tests behave as they normally do, they may write anywhere outside the
  project; up to 2 GB is kept until the check ends, then thrown away. If that cannot be set up, those writes fail.
- **`~/.fx`** is a throwaway copy. Saved sessions are the real ones, so a command can read and change them. It can
  also read the rest, including the ChatGPT sign-in when the run uses ChatGPT.
- **Renewing the ChatGPT sign-in** is blocked by name inside the box, so a renewal cannot get lost. That stops
  accidents, not a command that is set on reaching the service another way.
- **Network:** the internet and your local network, so **anything the box can read, it can send away.** Of the
  services that listen only on your own computer it reaches just Stolos. A server started in the box opens in your
  browser when you ask.

## On a Claude model

Stolos starts the Claude Code you have installed and signed in to. It has no sign-in of its own for it, and never
reads, stores or passes on yours.

- **Your sign-in** is in your real `~/.claude`, and Claude Code renews it there, so that folder is in its box and
  writable. Your sessions, settings and history in it are hidden when the run starts.
- **Each command** Claude runs gets one more box around it. In there `~/.claude` is empty but for your skills, and
  Claude's settings and the token of the run do not exist.
- **Claude's own file tools** run beside those commands. Claude Code itself refuses them everything in `~/.claude` but
  your skills, also what another program puts there later, and any change in it, also through links. A link swapped at
  the very moment of reading could get past that.
- **What you or the project set up for Claude Code** takes no part: hooks, plugins, permissions, MCP servers, and the
  hooks and inline commands of skills. In "Ask first" a skill cannot allow itself a tool either.
- **Never the paid API:** keys and addresses for Anthropic in your environment are not handed on, and a Claude Code that
  is signed in without a Claude plan is not used. When your plan is
  used up and you have switched on extra usage there, Stolos says so as soon as it costs money.
- In "Whole computer" there is no box, and a command can read the sign-in like any other file of yours.

## Practice runs

While nothing else runs, Stolos repeats corrected requests on a copy of the project (see
[architecture](docs/architecture.md#practice)). The `practice` setting turns this off.

- The copy is kept in the data folder and removed after use. Secret-named files and git folders are never copied.
- Its boxes have no internet and no local network, only the model connection. The real project and its other git
  checkouts are hidden in them. fx's saved sessions are empty there, and a practice run leaves none behind. Nobody is
  asked anything, and nothing can be run outside.
- They can still read what any box can read, including your other folders and notes, so a practice run could come
  across the corrected work in a copy you keep elsewhere.
- **A kept rule is written by a model** from your correction and what is in the project, and it goes to later agents
  with every message. A project that carries instructions for models could shape it. It stays in that project until you
  make it hold everywhere. Each rule is shown with its evidence and can be forgotten.
- **The judge is a model too.** It has to tell your corrected answer from the one before, but it can still be wrong.

## What is hidden

Hiding goes by **names**, never by contents.

- In the project: env files (not templates), private keys and certificates, credential files, keystores, password
  databases, saved cookies, `.txt` files with a word such as key, token or password in the name, and anything but
  source code in a folder named like a key store. A committed file that
  has not changed stays readable, except env files. Logins are cut from git remote addresses.
- In your other folders: the same, plus names with words such as secret, wallet or password (source code and media
  excepted). Key folders are empty. Git settings show only `[core]` and `[extensions]`.
- A folder is shown only once it has been searched to the end (up to 10 minutes each). A folder with a drive mounted
  inside is covered file by file; if that takes more than 600 covers, it is not shown.
- A new secret in the project reopens the agent's box at your next message.

## What is NOT protected

- **Secrets not named as such:** in an ordinary text or settings file, in a run-together name, or inside
  `node_modules`, `target`, `dist` or a Python environment (elsewhere also `build`, `.next`, `__pycache__`).
- **Git history**, in any repository: whatever was committed can be read.
- **Tokens** in bare repositories, worktree settings of another repository, files a git setting includes, the query
  part of an address, and the settings of tools such as git and fx.
- **Timing:** a secret that appears or is replaced during a turn can be read until the box reopens. Deep inside your
  other folders, a new one waits for the next search (up to 30 minutes).
- **Drives mounted into your folders** later than the last search: secrets deep inside can be read until the next one.
- **What the agent leaves in your project** (scripts, `package.json`, the hooks of a new repository) can run later
  outside the box. Look before you run it.
- A project with more than 2,500 files that look like secrets is refused.

## When the box cannot start

It needs bubblewrap, pasta (package `passt`), `setpriv` (util-linux) and permission for a normal user to create
namespaces. Stolos says what is missing. Auto then runs **with no box** and asks before each edit and command;
nothing is hidden, and no check runs.

## Reporting a vulnerability

Please report privately through GitHub's private vulnerability reporting on this repository
(Repository → Security → Advisories → Report a vulnerability), or open a public issue that
describes the problem area without exploit details and asks for a private channel. Never include
secrets, tokens, or private workspace contents in a report.

## Supported versions

Only the latest release on `main` is supported. Fix whichever you run from `main`.

## Response

This is a small local project maintained in spare cycles. Expect an acknowledgement within a few
days; fixes land as ordinary commits with a regression test, and the changelog notes security
fixes.
