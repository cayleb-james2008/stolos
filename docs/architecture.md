# Architecture

Stolos is a local app with its own window. You pick a folder, say what you want, and one main
agent does it inside a sealed box where that folder is the only project it can change. It does not
host a model. The agent runs in [`fx`](https://github.com/vercel-labs/fx), driven over ACP
(JSON-RPC on standard input and output), or on a Claude model in your own Claude Code.

## Processes

```mermaid
flowchart LR
    W["Window<br>Chromium app or a tab"] <-->|"HTTP and SSE, 127.0.0.1:4780"| D["Stolos daemon<br>Node 26"]
    subgraph box["Sealed box: pasta + bubblewrap"]
      FX["fx or Claude Code: main agent and helpers"]
    end
    D <-->|"JSON over stdio"| FX
    FX -->|"one loopback port, one token per process"| D
    D -->|"git"| S["Private snapshots"]
    D -->|"facts file"| C["stolos-core (Rattle)"]
```

`bin/fleet-ide` starts the daemon if needed and opens the window. Each run has its own engine
process. It starts when you begin to type and closes after 10 idle minutes. Reading an old run starts
nothing. Checks get boxes of their own.

A click on a local address in a reply opens that one port of the box on this computer
(`box-port.ts`), under another number when the port is taken here, and shows the page on the Preview
tab beside the chat. While that server runs, the box stays, for up to 8 hours after the last click.
The app's own window frames its own address only, which is what keeps a page the agent wrote there from
moving to another service. A server on `127.0.0.1` or `localhost` stands inside `/page-frame.html`
(`page-frame.ts`), which may frame them and does so for the app alone. Such a server is at another port,
so it is another origin, and the request guard refuses it; Stolos's own port is never framed. The server reads
the page's headers first (`local-page.ts`): one that forbids framing, or has a certificate of its own,
is offered in a window instead.

From inside the box the one host port reaches two things: Stolos's own tool server, and a proxy that adds
the key for OpenCode Go, OpenRouter or NVIDIA NIM. The agent has `check`, `ask_him`, `run_outside` and `plan`
of its own (`run/door.ts`). With Code-Mode on, the default, `tools_search` and `tools_run` reach the rest:
`note`, `search`, `oss_scout` and the connected MCP servers (`tool-servers/codemode.ts`). With it off,
`search` and `note` are tools of their own.

| Tool | What it does for the agent |
| --- | --- |
| `check` | Runs a test, type check, lint or build (5 minutes at most) and says which failures are new. |
| `run_outside` | Asks you for one exact command outside the box, and runs it once if you agree. |
| `ask_him` | Puts a question that only you can answer on a card, and waits. |
| `plan` | Shows the steps of a big job. |
| `tools_search` | Finds a tool among `note`, `search`, `oss_scout` and the connected MCP servers. |
| `tools_run` | Runs one of them, or a few in a row written as JSON. It runs no code of the agent's. |

## Engines

`run/engine.ts` says what an engine does (`start`, `prompt`, `steer`, `compact`, `setOption`, `close`) and
drives `fx`. `claude/engine.ts` drives Claude Code. `acp/engine.ts` and `acp/adapters.ts` drive other ACP
command-line agents (`opencode`, `codex`, `gemini`, `pi`). Each runs inside `bubblewrap`; for the ACP ones
`box-acp.ts` gives the run its own settings and caches, without your OpenCode plugins or `~/.gemini`.
`acp/quota.ts` reads their sign-in state and plan limits.

Claude Code gets a folder per run (`claude/folder.ts`) with its own settings, skills, helper roles and boxed
commands; read-only helper roles receive `Read`, `Glob`, and `Grep` (never `Bash`). When a run switches
engines or loses a saved session, `run/handover.ts` tells the new one where things stand, from the run's log.

## Messages, memory and runs

- A request typed with no project open goes to the one your words mean: the names and `aka:` in your project
  notes, the same rule Fleet uses (`run/which-project.ts`).
- `intake/classifier.ts` sorts each message. A trivial one is offered no skills or notes. A bigger one also
  gets a short note to the agent: the goal, the quality bar, the checks to run and how to verify
  (`intake/spec.ts`).
- The `oss_scout` tool looks up open-source projects and MCP servers and checks a local folder's licence; it
  only reads (`intake/oss-scout.ts`, `intake/oss-vet.ts`).
- `memory.ts` tells a new engine where your rules, your notes folder and this project's note are and what
  earlier runs did, and writes the `note` lines. `memory-index.ts` keeps a local SQLite search index of your
  notes (not `vault/archive/`), skills, lessons and earlier runs, served by `routes/memory.ts`.
- A helper's model depends on its job (`run/helper-models.ts`): a scout gets a smaller model of the chat's own
  connection, a builder the middle one, a reviewer the chat's own, never a dearer one than the chat's. Claude Code
  reads it from the agent's file (`haiku`, `sonnet`, `inherit`), fx from a profile written for that connection; the
  other engines choose for themselves. The screen names a model only once the engine has said which one a helper runs
  on. What helpers post is kept in a file per run (`run/swarm-board.ts`).
- `routes/workspace.ts` and `routes/terminal.ts` serve the side's Files, Changes and Terminal tabs: files, Git status and what changed in one
  file since the last commit (`routes/workspace-diff.ts`, which runs nothing the project's Git settings name),
  all read-only, and a terminal: in the box for a project, a plain one for a chat in the home folder, which no box can hold.
- `@` in the message box asks `/api/projects/:id/files?q=` (`file-names.ts`): in a Git project Git's own list, so
  ignored files stay out, and no secret is named. The list is kept for 5 seconds.
- A terminal's shell lives with its run (`run/shells.ts`), not with the screen that shows it. It ends on Stop,
  when the run is removed, when Stolos ends, or to make room for a newer one (eight live at most, and its
  terminal says so). Being quiet ends nothing. It has its own way to open a port, so Preview reaches a server
  started there. What it printed is kept (64 KB) and numbered, and a screen that looks again takes only what
  it has not seen. His commands go to it one at a time (`run/shell-jobs.ts`), so that it is known which one
  runs: Ctrl+C or its Stop signals that one's programs and the shell, never what he started with `&`.
- "Wrap up" lists what a check after the last change passed and what it did not (`run/wrap-up.ts`).
## Fleet's note on each message

With [Fleet](https://github.com/cayleb-james2008/fleet) installed, every message you type also goes to
Fleet's hook program (`fleet/hooks.py`, in the folder the `~/.local/bin/fleet` command runs). What it
answers goes to the agent with that message: the project's note, an open run page and your rules for
that kind of work, each once per run. Stolos keeps what was said in the run's log and sends it again,
with your own words from Fleet, after a summary or when another engine takes over. A hook that takes
longer than 1.5 seconds or fails is left out. Fleet keeps your messages in its own private store, as it
does for your other apps. Without Fleet nothing is asked.

## Chats in OpenCode

With OpenCode on this computer, a chat there and a run here are one thing on two screens
([ADR 0017](adr/0017-one-chat-two-screens.md)). It lives in OpenCode; nothing is copied. All of it is in `server/src/opencode/`:

- `service.ts` finds the server OpenCode runs (`~/.local/state/opencode/service.json`), calls its API and listens to its
  events. It sends the password in that file to this computer only.
- `list.ts` keeps the rows: chats you looked at, of the last 30 days, and what works or is new. A helper's chat is no row, it
  stands in the chat that sent it out (`tops.ts`), which counts as working until its helpers are done. `folders.ts` puts each
  under its project. A chat with no name yet goes by its first words.
- `open.ts` and `talk.ts` turn the messages of an open chat into the events every run has, so one screen draws both: letters
  as they are written, steps and diffs (`steps.ts`), helpers (`crew.ts`), questions and permissions, also a helper's (`asks.ts`,
  `waits.ts`). Older requests are read when you scroll up. Pictures a tool shows or an agent opens stay where OpenCode keeps them
  and are fetched one by one.
- `chats.ts` passes on what you do: words and pictures, taking back, stop, answers, name, model, what you have seen, removing.
  OpenCode hears of a new run with its first words, so it gets no empty chats. “Ask first” is two permission rules of that chat
  (`rules.ts`), which its helpers inherit. `words.ts` finds a chat by what you said in it, read when you search.
- `opencode/gui/` holds what both screens have to say alike, because the plugin may only use files of its own folder: how each
  request stands (`asked.ts`), which checks still fail (`checks.ts`), why a chat is not finished (`ends.ts`), what a command
  would do (`may.ts`), and what you mean by words of your own at a step (`spoken.ts`). A plain yes runs it. With “yes, but …”
  OpenCode gets a no that holds your words for the agent (`words.ts`), and when the agent asks for the same step again, Stolos
  says yes to it once (`waits.ts`).

When the line breaks or OpenCode starts again, everything is read anew and an open chat is loaded again (`run.reload`). With
OpenCode closed the list stays. While a Stolos screen is open, and when you open a chat, start a run or send, Stolos runs
`opencode service start` (no window), at most every 10 seconds and in a systemd scope of its own, so that it does not end with
Stolos. It does so only where OpenCode is installed and has had chats in Stolos before. Such a chat has no box, no snapshots, no Undo and no result line: OpenCode does the work, by
its own permissions. A Stolos with its own `FLEET_IDE_DATA` leaves your chats alone, and
`STOLOS_OPENCODE_SERVICE` names another service file or switches all of this `off`.

The plugin in `opencode/` is the other direction. Inside OpenCode it shows what Stolos's side shows: what needs your yes, who
works on it and what was said last, the helpers, the latest pictures, how far it is (the boxes of the run page in your notes that
names the chat, or its to-do list), the last check, your other chats and your plans. It adds the runs that are in Stolos only to
the start screen, and opens a chat in the Stolos window (`fleet-ide run ID`). The words and the order both sides share are in
`opencode/gui/side.ts` and `words.ts`, the chats' names in `names.ts`, the pixel soldiers in `soldiers.ts`. `along.ts` takes the panel along from chat to chat, `column.ts` gives it its width.

## One message, from Enter to the result line

1. The daemon records a snapshot of the project, then sends your words to `fx`.
2. The agent reads, edits and runs commands. In Auto nothing asks. A command that has to run
   outside the box becomes a card; one yes runs that exact command once.
3. A second snapshot shows what changed. If nothing did and no check ran, the result is
   `ANSWERED` and the screen shows no card.
4. A check must have seen exactly the final files. When only documents, pictures, sound or video
   changed, Stolos starts none itself. The agent's own run counts when it did;
   otherwise Stolos runs one in a box, with a limit of 3 minutes.
5. If the check fails, it is run again on the files from before, in a box that keeps nothing. The
   failures are compared by name. One that your change caused goes back to the agent, at most twice.
   Python packages installed for your user in `~/.local/lib/pythonX.Y` are read-only in the box,
   like your other tool folders. A Python module still missing makes the check one that could not
   run in Stolos: the result names the module and one install command, never VERIFIED, and no
   smaller check covers it. The same failing check is not run again in a loop.
6. If the agent changed or removed lines of tests from before, those tests are put back as they were
   and run against the new code. The agent hears of it once, and the result line names what no
   longer passes.
7. The [Rattle core](rattle.md) turns the facts into a word and a sentence. The result line offers
   the changes, the check output and Undo, which keeps any file you have edited since.

A snapshot holds no file that Git ignores. Code and text up to 1 MB are always stored. Of everything
else the smallest come first, up to 500 MB and 5,000 files at once, and none over 20 MB. What stays out
has a stand-in in the tree, made from its size, time and inode, so it still shows when it is made,
changed or deleted (`snapshots-standins.ts`). A folder with more than 250,000 files, or one that takes
longer than 15 seconds to list, is refused. The first snapshot is taken when a project is added.

So that losing a file no snapshot holds can be undone, `attic.ts` copies each into a private folder next
to the shadow repository before the agent gets your message (a copy that shares its blocks where the
disk can, else only files up to 1 MB and 50 MB in all). After the turn, one that is gone, or one that
was only left out for its size and changed, is listed with the changes and Undo puts it back where
nothing else now is. The other copies are thrown away; the last 20 turns with losses in each project
keep theirs. Not covered: a new file over 20 MB (listed, and Undo leaves it), dependency, build and
cache folders, anything past 5,000 files or about 0.3 seconds, secret-looking files (never copied), big
files where the disk cannot share blocks (named, not restored), an ignored file that was rewritten
rather than deleted, and links that Git ignores. A turn cut off by a restart goes on by itself at the
next start, in the same turn, with one line in the chat; its changes since the turn began are listed
and Undo takes all of them back, while a file you changed after Stolos had stopped is listed as
"Changed after Stolos had stopped" and Undo leaves it alone. It goes on only once per turn: a second
death, a turn you stopped, a practice run and a last sign of life over 12 hours old end as stopped
instead (`run/recover.ts`, `run/resumed.ts`).

Stop works in every phase. While the agent works, what you type steers the same turn; once the work is
over it begins the next one. Such an addition is `turn.steered` with its own `id`, and the chat says it
still waits until `turn.taken` names it: when the engine answers that it took it in, or when the prompt
that carries it goes out. A picture goes with it where the engine takes one in the middle of its work
(Claude Code); otherwise it waits for the next prompt. One that waits in Stolos itself is `turn.held`, and
only that one can be taken back (`POST takeback`): `turn.withdrawn` removes it from the chat and from
everything that reads what you said. When you press Stop, what no engine has taken goes out at once as one next
message (`user.message` with `again`, the ids it stands for, `run/added.ts`); a second Stop ends that
too. A run that is closed, a lost engine and a practice run send nothing by themselves.

Your words count as heard once an engine that had them ended its part alive and still remembers them
(`run/heard.ts`, `run/delivery.ts`). All others are kept with the end of the turn (`unheard`) and go
along with your next message, which says that they may not have arrived: better twice than never. The
one exception is a message the model service turned down twice for what is in it. That one stays behind,
or it would block the run for good. When the daemon dies in the middle of a turn, the next start goes on
with the same turn by itself and carries along every word the engine never had; when it cannot (see
above), it marks the turn as stopped, keeps everything you said in it, lists what changed since the
turn began and offers Undo for it. A file you changed after Stolos had stopped stays yours.

Every request of the screen that changes something carries a name (`x-request-id`). When its answer gets
lost, the screen asks once more under the same name and gets the first answer; it is not done twice
(`once.ts`).

One agent does each job by default. Stolos itself decides when a helper joins: a fresh read-only reviewer when a big job
(three or more files, or sixty changed lines) is ready to be checked, and a split only when the request lists three or
more truly separate parts. A helper joins only when the app's own record shows that a helper beat one agent alone for that
kind of job and model, on at least three real runs each way: more jobs ended clean (VERIFIED or ANSWERED), and not slower.
Every finished turn is counted, in `helper-record.json` in the data folder (`run/helper-record.ts`). With no such record
the job stays with one agent. The model does not start helpers on its own.
While a turn or practice uses a free model, one that is withdrawn by the service, refuses the request or stops
answering is replaced in the same turn by another free model of a connected keyed service (OpenRouter `:free`,
NVIDIA NIM free hosted chat, or any free OpenCode Go model); one line in the chat
says which model it moved to. It never falls back to a paid or metered model (ChatGPT, Claude, or a model not
marked free on OpenRouter or OpenCode Go), and with no free model left the turn stops cleanly and says so. A
paid plan that is used up also goes on only with a free model. Your default model is not changed.

Every run works in the project folder itself, in a Git project too, so what it reports as done is there to be
seen. A second run in the same folder starts at once and its chat says so in one line: both
results name the other run (`shared`), Undo is left out except for lost files that no snapshot holds, neither
repairs a check that broke, and practice leaves such turns out. No run waits for another, except for the moment
in which Undo puts files back (`run/folders.ts`).

## Practice

Practice starts when something happens, not on a timer: you write "never repeat" or the like, the same kind of
trouble shows up in two runs, or `/api/learned/trigger` is called (`practice/practice.ts`). Setting
`FLEET_IDE_PRACTICE_MS` above its default of `0` also lets it run while you are idle. At the end of each turn
`practice/trace-capture.ts` notes corrections, checks that failed and were then fixed, Undo and repeated tool
errors, and `practice/ace-notes.ts` keeps short notes on them. Then:
1. A hidden run reads it and names the rule that would have avoided the correction (or the change that made the fix
   work), and what any good answer to that request has to meet.
2. A judge, another hidden run that is told neither why it is asked nor whether a rule was used, must say no to the
   answer that failed and yes to the corrected or fixed one. Otherwise nothing is learned.
3. That request is repeated on a copy of the project from before it and judged: with the rule until it is right
   twice (two wrong answers end it), then once without. The rule is kept only when that one is wrong. A lesson on the
   same thing as a kept one merges into one better lesson; an edit changes one entry only.
4. Up to two exams of earlier rules are repeated with the new rule. Two wrong answers to one of them drop it.

`practice/ahe-manifest.ts` records what each kept rule is expected to fix. `practice/rrsi-gate.ts` turns down
a rule that was tried or reverted before, and handles Revert.
A kept rule rises and fades by use. A message that ends right (`VERIFIED` or `ANSWERED`) keeps it fresh and brings it
back up to its start weight at most. It is tried again on a real job twice with it and twice without it under a blind
judge: a job it helped raises its weight, a job that did not help lowers it, and one that is right without it and
wrong with it drops it. A rule that is not used loses weight over time (half every 30 days); below 0.5 it fades out
of the agent's messages. When the model changes, the rule stops counting at once and is tried the same way on its
saved real job on a free connection; only if it still helps is it trusted there again, with a score measured on that
model alone. A lesson record names the model and service it came from, and scores from two different models are
never shown or added together as one number. A rule whose weight has fallen
to the fading mark is tried on its saved real job while he is idle too, and is kept or dropped on the result. A rule
on a model the practice box cannot run stays waiting and is not sent. A faded or dropped rule leaves the active list
and appears in the Memory tab with its reason next to it. One quiet line under the list names the last practice and
what it kept or dropped.

Practice runs are normal runs in boxes without internet and at low priority, so learning uses a free model of a
connected keyed service, never your ChatGPT or Claude plan and never a metered model. A run on Claude, ChatGPT or
another engine teaches the same way when the evidence is there. It starts at most 3 sessions a day and stops before
the next try once a day has spent 250,000 tokens; each run may take four times as long as your first one did (10 to 60
minutes). When the day's limit is used up, it waits for tomorrow. When a free service refuses or its free limit is
used up, practice stops until tomorrow with no error shown to him. Anything you send, typing in a run, or the
`practice` setting stops it. What was already measured is kept, and it goes on from there later. A copy has a git history of one commit,
not yours.

## Modes

| Mode | What it does |
| --- | --- |
| Auto | Default. In the box; only outside commands ask. |
| Ask first | In the box; each change and command asks. |
| Whole computer | No box: it can change anything you can. Programs it starts in the background end with the run. |

Without a working box, Auto asks like Ask first, and Stolos says so.

## Modules

All paths are under `server/src/`.

| Module | Job |
| --- | --- |
| `main.ts`, `server.ts`, `once.ts`, `routes/` | Start, request guard, one answer per request, HTTP API, static screen. |
| `run/runs.ts`, `run/run.ts`, `run/session.ts` | All runs, one run, its state between turns. |
| `run/turn.ts`, `run/evidence.ts`, `run/proof.ts` | The turn loop and what counts as proof. |
| `run/compare.ts`, `run/old-tests.ts`, `run/manual.ts` | New or old failure, old tests, "Check now". |
| `run/folders.ts` | Who works in which folder: nobody waits, and each result names who else was there. The chat is told once, and again only when it is another run. |
| `notify.ts` | A `notify-send` notification when a run finishes, asks or stops with an error while no window is in front. |
| `run/agent.ts`, `run/engine.ts`, `run/launch.ts`, `rpc.ts`, `lines.ts` | The engine of a run, its box, `fx` over ACP. |
| `run/run-children.ts` | Ends the programs a run started in "Whole computer", which can leave its process group. |
| `claude/engine.ts`, `claude/launch.ts`, `claude/wire.ts` | Your Claude Code as the engine. |
| `claude/stream.ts`, `claude/tools.ts` | What it reports, in the words of `fx`. |
| `claude/folder.ts`, `claude/skills.ts`, `claude/prompt.ts`, `box-claude.ts` | What it gets and what it sees. |
| `claude/account.ts`, `claude/program.ts` | Its models and your plan's usage; where it is installed. |
| `run/message.ts`, `run/delivery.ts`, `run/heard.ts`, `run/login.ts` | A message, its way to the engine, what was not heard; the ChatGPT sign-in. |
| `run/handover.ts`, `run/fallback.ts` | What a new engine is told; the next free model when the current one is used up, withdrawn, refuses or stops answering. |
| `run/listener.ts`, `run/door.ts`, `run/agent-tools.ts`, `run/outside.ts` | The agent's tools, and approved commands. |
| `run/asks.ts`, `run/permission.ts` | Cards waiting for your answer. |
| `run/events.ts`, `run/updates.ts`, `run/cards.ts`, `run/helpers.ts`, `run/helper-models.ts`, `run/to-helper.ts`, `run/run-tools.ts`, `run/crew.ts`, `run/helper-record.ts` | Events, tool steps, helpers, the app's decision when a helper joins, and its measured record by job shape. |
| `run/changes.ts`, `run/history.ts`, `run/recover.ts`, `run/resumed.ts` | Diffs, undo, clean-up after a restart, the turn that goes on. |
| `run/prompt.ts`, `run/skills.ts`, `commands.ts` | The agent's instructions, helper roles, your skills and commands. |
| `run/look.ts` | A run that changed nothing gets a short look, then a change, answer, plan or one question; only a long quiet run with no tool running and nothing changed is stopped. |
| `box.ts`, `box-view.ts`, `box-home.ts`, `box-git.ts`, `box-cover.ts`, `box-port.ts` | The sealed box. |
| `secret-files.ts` | The one list of secret-looking names. |
| `snapshots.ts`, `snapshots-take.ts` and siblings | Shadow git: record, compare, restore. |
| `attic.ts`, `attic-restore.ts` | Copies of files a snapshot leaves out, and their undo. |
| `checks.ts`, `check-words.ts`, `check-project.ts`, `check-output.ts` | Spot, run and read checks. |
| `verdict.ts` | Asks the Rattle core; holds the TypeScript mirror. |
| `opencode/`, `routes/chats.ts` | The chats that live in OpenCode: list, open, live, and what you do in them. |
| `connections.ts`, `key-store.ts`, `model-proxy.ts`, `model-catalog.ts` | Model services, keys and lists. |
| `practice/practice.ts`, `practice/lesson.ts` | When to practise, and from a correction to a kept rule. |
| `practice/find.ts`, `practice/coach.ts`, `practice/judge.ts` | Spot a correction, ask for the rule, judge an answer. |
| `practice/stage.ts`, `practice/rehearse.ts`, `practice/leftovers.ts`, `practice/worktrees.ts` | The copy, the hidden run in it, what it must not see, and throwing it away. |
| `practice/learned.ts`, `practice/exams.ts` | The kept rules, unfinished practice, daily cost and the exams. |
| `practice/forms.ts` | A lesson as a check, skill, tool or role in the project folder, and its delivery. |
| `memory.ts`, `project-memory.ts`, `fleet.ts`, `run/fleet-note.ts` | Your notes and rules, earlier runs, and Fleet's note on each message. |
| `store.ts`, `store-events.ts` | `state.json` and one event log per run. |

The screen is in `web/src/`. One reducer, `web/src/lib/run-state.ts`, turns events into what the
components draw. Its rules are in [DESIGN.md](DESIGN.md).

## Events

Each event is numbered, logged and sent over `GET /api/events`. Removal events are only sent.

| Group | Types |
| --- | --- |
| Runs | `session.created`, `session.updated`, `session.info`, `session.error`, `session.removed`, `project.removed`; only sent: `run.show` (open this one), `run.reload` (read it anew) |
| Turn | `user.message`, `turn.started`, `turn.steered`, `turn.held`, `turn.withdrawn`, `turn.taken`, `turn.ended`, `turn.cancelled`, `turn.resumed` |
| Agent | `message.delta`, `thought.delta`, `tool.call`, `tool.update`, `tool.pictures`, `plan`, `helper`, `memory`, `noted` |
| Waiting | `ask`, `ask.done` |
| Proof | `check`, `changes`, `result` |
| Other | `notice`, `config`, `commands`, `usage` |
| OpenCode | `state.changed` (the list is another one), `models.changed` (only sent) |
| Practice | `learned` (in the session a rule came from), `learned.updated` (only sent) |

## HTTP routes

POST bodies must be `application/json`.

| Route | Methods and tails |
| --- | --- |
| `/api/` | GET `events`, `health`, `state`, `skills`, `search/runs`, `fs/list`, `connections`; POST `settings` |
| `/api/connections/:id` | POST the key; POST `/forget`; GET `/api/connections/engines` |
| `/api/tools` | GET each tool server + Code-Mode token stats; POST `/:name` with `{use}` as `ask`, `always` or `off` |
| `/api/memory` | GET `status`; POST `reindex` |
| `/api/projects` | POST; GET `for?text=`; then `/:id/remove` (POST) and `/:id/files?q=` (GET) |
| `/api/learned` | GET; POST `trigger`, `/:id/forget`, `/:id/everywhere`, `/:id/revert` |
| `/api/sessions` | POST a new run |
| `/api/sessions/:id` | GET; also `/events`, `/changes`, `/diff`, `/helpers/:name`, `/pictures/:name`, `/swarm`, `/files/tree`, `/files/read`, `/git/status`, `/git/diff`, `/terminal/stream` |
| `/api/sessions/:id/` | POST `warm`, `again`, `seen`, `show`, `prompt`, `steer`, `takeback`, `cancel`, `answer`, `config`, `model`, `compact`, `rename`, `check`, `undo`, `keep`, `open-port`, `attach`, `remove`, `swarm/post`, `terminal/input`, `terminal/interrupt`, `terminal/give`, `terminal/stop` |
| `/api/front` | POST `{window, front}`: whether that page is in front. `window` is the name it opened `/api/events?window=` with. |

## Your data

- The data folder is `~/.local/share/fleet-ide/` (`FLEET_IDE_DATA` moves it): `state.json`,
  `sessions/` (event logs, with your pictures), `pictures/` (pictures tools sent back, gone with the run), `logs/`, `shadow/` (snapshots), `agents/`,
  `claude/` (Claude Code's folder for each run, gone with the run), model lists, `learned.json` and `exams/` (the rules and what their answers must meet), `no-project/` (one empty folder for each run that has no project, gone with the run), and `tmp/`, `runs/`, `c/` and
  `copies/` (project copies), which are cleared at start. Folders are 0700.
  A run with no project is listed under "No project" on the left. Its agent is told that his projects can be read and that a change on the computer goes through `run_outside`.
- A broken `state.json` is moved aside. One that cannot be read stops startup.
- Your notes folder (default `~/Work/vault`) is read at the start of a run. Stolos writes there only
  the `note` lines. `fx` keeps its sessions in
  `~/.fx`. The box keeps lists of what it hides under `~/.cache/stolos/`.
- The daemon listens on `127.0.0.1` only and checks `Host`, `Origin` and the fetch site. Stolos
  sends no telemetry. Your prompts and whatever the agent reads go to the model service you pick.
- Model keys go to the system keyring, or to a private file in the data folder if that fails (with optional fallback to `OPENCODE_API_KEY`, `OPENROUTER_API_KEY`, or `NVIDIA_API_KEY`/`NGC_API_KEY` in the daemon's environment, never written to disk).
- In the box the project is writable. Your usual folders (Desktop, Documents, Downloads, Music,
  Pictures, Videos) and those holding your other projects and notes are read-only. Hidden folders
  are absent apart from a short list of tool folders. Secret-looking files are covered. In the
  project, committed and unchanged ones stay readable (env files never do). Snapshots do not store
  the contents of uncommitted ones, so Undo cannot restore those.
- Limits: the box has internet access, so a command in it can send what it can read. The agent sees a
  throwaway copy of `~/.fx`; only saved sessions are kept. On a ChatGPT run that copy includes the
  ChatGPT sign-in file. [SECURITY.md](../SECURITY.md) has the whole list.
