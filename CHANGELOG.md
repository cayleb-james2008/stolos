# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.18.1] — 2027-01-01

### Mended

- The panel in OpenCode is a column wherever you open it. First opened in a narrow window, or from OpenCode's own “+”, it took
  two thirds of the window once that was wide. A width you drag stays yours.
- In the terminal the next commands no longer wait forever when a program you left running behind (`npm run dev &`) printed at
  the very moment a command was done.

## [0.18.0] — 2027-01-01

The side says what goes on, not what was asked.

### The side, in Stolos and in OpenCode

- **What goes on, in one look.** From the top: what needs your yes, who works on it and what was said last, the helpers as pixel
  soldiers with what each does now, the latest pictures, one bar for how far it is, the last check, and how much of your plans is
  used. The long list of what you asked for is gone; what is still open of it is one click away.
- **What waits for you is said in words:** the question itself, or the step that needs your yes, also for your other chats.
- **The latest pictures.** What an agent looked at or made shows in the side and under the step in the chat, also in OpenCode's
  chats, where Stolos left them out before. A click opens one large.
- **The panel in OpenCode** goes along from chat to chat until you close it, lists what waits for you, works or is new in your
  other chats and the ones you used last, and opens the chat in Stolos.

### On its own

- **Stolos needs no OpenCode window.** It starts OpenCode's server itself, without a window, while a Stolos screen is open, and
  again when it was stopped or crashed.

### Easier to read

- The list on the left goes by when you last used a chat; folders that have been quiet are folded.
- A chat is called by what it is about, not by the skill or the file path its first message began with.
- Long texts an agent or you pasted are set like a page instead of showing their marks.
- Tabs stand evenly, and a count is a number beside the word.
- While a job works, Changes lists the files it has changed so far.
- The model list is wide enough for long names, and says “Free” once.
- Settings and the side name the same colours and the same time when a plan runs low.

### Mended

- A chat in your home folder has a terminal now. It is a plain one, as on your desktop, and says so; in a project it stays in the box.
- What OpenCode's own rules allow at once no longer says "You said yes to".
- “Say what is wrong” pressed by mistake: Escape takes “Not right:” back, and it is gone when you go to another chat.
- “Took” counts from your words to the last answer, without the time it waited for you, and is the same in both apps.
- A request you stopped and then made again in the same words no longer counts as stopped.
- A click into the terminal puts the cursor into its command line.
- Search results and the line to go on with on the start screen show words without marks.
- A list of more than fifty points has one bar that stays inside its card.

## [0.17.0] — 2027-01-01

Stolos and OpenCode are two screens on the same chats.

### One chat, two screens

- **Your OpenCode chats are in Stolos,** under their folders, with their steps, changes, pictures, helpers and questions. What
  happens in one shows in the other as it happens, letter by letter.
- **Begin in one and go on in the other.** A new run in Stolos is a chat in OpenCode from its first words. What you add, take
  back, answer, stop, rename or remove, the model you pick and what you have seen count on both.
- **Helpers may work on after the answer.** The run stays marked as working until they are done, each row says what its helper
  does now, and a question from a helper stands in the chat under its name.
- **OpenCode may be closed or start again.** The list stays, an open chat loads again by itself, and opening a chat or sending
  starts OpenCode's server.
- **A panel for OpenCode** ([INSTALL.md](INSTALL.md#5-with-opencode)): what you asked for, who works on it, the last check, short
  lists on the start screen, and “Open in Stolos”. Runs that are in Stolos only are in those lists too, and `Ctrl+P` there finds
  them. The Fleet tab here shows the same.
- **What is done and what is not, at one look.** Under “What you asked for” each request says how it stands: done, working,
  stopped, a check fails, or you said no to a step. A check that failed counts until that check passes, whatever you ask for
  next, and “go on after all” takes up what was stopped. A chat that is not finished says so in the lists of both apps, however
  its answer sounds.
- **“Ask first” counts in both,** for that one chat and the helpers it sends out. Before your yes you read in plain words what a
  command would do, what it deletes or overwrites first, and the lines a change would touch.
- **One button stops all helpers,** and each can be stopped by itself.
- **What you typed and did not send stays** when the chat is removed in the other app: it comes back in your next new one.
- Such a chat runs in OpenCode, by OpenCode's own permissions and not in the box, so it has no Undo and no result line.

### Talking to it

- **Yes and no in your own words.** “Yeah sure, go ahead and look at it” in the card or in the message box is a yes, “no, leave
  that one out” is a no and goes along as the reason. “Yes, but leave the picture as it is” reaches the agent before the step
  runs, and a step that fits it then runs without a second question. “What does it do exactly” is answered by the agent, which
  then asks again. What leaves a doubt answers nothing, and says so.
- **Search takes the words you remember,** in any order, in all you have said. It opens the chat at that place and marks them.
- **A page you paste is set as one,** with its headings, lists and code. A very long text is folded to its beginning, with “Read
  more”, and a search opens it where it found something.
- **“Say what is wrong”** under the newest answer puts the start of your sentence into the message box, in both apps.
- **Steps say what they are for:** “Ran a check”, “Saving it in Git”, “Looking at the files”. The time of an answer leaves out the
  time it waited for you.
- **Dictated text arrives whole.** Programs that type for you on Wayland (`wtype`, which voxtype uses) put letters where Escape
  or Backspace are, and Chromium dropped the first one and took others away. Stolos writes what was meant. After the search is
  closed your words go on where the cursor was, and what you say while it stands in the model search goes into the message box.

### Also

- In half a window the side stands beside the chat. The run list makes room for it and comes back at the button beside the name
  of the run.
- A window that gets another size keeps the chat where it was: at the newest words, with nothing empty under them, or at the line
  you were reading.
- On OpenCode's start screen no row moves under your mouse: one that ended says so where it stands.
- A chat says so while it is being summed up, whichever of the two apps began that.
- “What each request changed” credits a change to the request that made it, also when you have written since.
- Older messages load by themselves when you scroll up, and the place you read stays where it is.
- Where no terminal can open, as in a chat that works in your home folder, it says so and why, with no button that cannot work.
- Where the run list is away, its button shows when another run waits for you or has finished.
- A start that fails says why, keeps your words and leaves no empty chat behind in either app.
- A command that waits for your yes, or was stopped while it did, is not called “Ran”.
- `fleet-ide run ID` shows one run in the Stolos window.
- Files lists what programs keep for themselves, with a dot before the name, after your own files.

## [0.16.0] — 2027-01-01

A calmer screen that behaves like the chat apps you already know, on the new, smaller Fleet.

### Talking to it

- **Your words land in the message box.** After a click anywhere, on a tab, or while Settings is open, what you type or
  dictate goes on at the end of what is there, and no Space or Enter presses the button you clicked before. Only a field
  you click into takes the cursor. With Tab and the arrows, keys press buttons as they always did. The box is there
  from the start, also in a project that has no run yet.
- **What you have not sent stays,** also when you close the window or Stolos starts again. Pictures you have to add again.
- **Say more while it works.** Your message stands in the chat at once, says “Still waits” until the agent has it, and
  can be taken back until then. Pictures too. If you press Stop first, it goes out by itself as your next message. Stop
  is a button of its own beside Send.
- **A waiting question takes what you say as its answer,** the oldest one first. Its choices look like buttons and it can
  be skipped. A card that asks for your yes takes no words.
- **“to NAME: …” reaches that helper,** by its name or the first word of it, and “Message” on a helper starts it for you.
- **`@` finds a file** of the project by name. Secrets and files Git ignores are never listed.
- **Copy** is on your messages, on answers and on every block of code. Beside an answer it says quietly which model gave
  it and how long it took.
- **Change the model, the thinking level or the permission at any time.** What runs is left alone; your next message
  uses the new pick.

### The window

- **Every column can be dragged,** keeps its width and goes back with a double click: the run list, the side, the file
  list and both columns of Settings. The whole gap beside an edge can be grabbed.
- **No line round the window** when you click something and then press a key.
- **One menu for model and thinking level.** One click or `Ctrl+'` opens it, ready to search: favourites and the ones you
  used last first, then each signed-in service. What you pick shows at once.
- **One side instead of two columns:** Fleet, Changes, Files, Preview, Terminal and Memory are its tabs, one button opens
  and closes it, and each run keeps the tab you chose. The chat keeps at least 640 px.
- **The chat stays with what you send** and holds still while you read further up.
- **OpenCode's keys:** `Ctrl+Shift+S` new run, `Ctrl+Shift+F` search, `Alt+↑/↓` other runs, `Esc` stop, `Ctrl+Shift+B` run
  list, `Ctrl+Shift+D` thinking, `Ctrl+.` Auto or Ask first. `Ctrl+K` lists every one.
- **A ring beside the model** says how full the chat's memory is. Its card can sum the chat up so it can go on.
- **Changes** shows the branch, what each of your requests changed and what is not saved in Git yet.
- **Preview** shows a page or a server on this computer beside the chat, and says so when nothing answers.
- **Terminal** keeps running while you look elsewhere, shows what runs and for how long, and can end one command alone.
  Stop ends everything in it, also on Ubuntu, where a server used to go on.

### Your runs

- **Start a run in any project from Search:** type its name and take “New run in …”, wherever it stands in the list.
- **The run list holds still.** Only your message, or the end of a piece of work, moves a run up. Each one says whether it
  asks you something, works, or finished while you were away, and so does a folded project; a pencil marks words you have
  not sent.
- **You are told when a run is done or asks** while no Stolos window is in front. Settings switches it off.
- **Every run works in your project folder.** A second run no longer gets a hidden copy, where it said “done” and your app
  stayed as it was. The chat says in one line which other run works there.
- **Helpers say how far they are:** how many are done, what each one does now and, once it has ended, what it found.
- **Plain words.** The screens no longer say workspace, shell, context or compact, and a signed-out Claude tells you what
  to type.
- **No heap of empty runs.** One you never used is opened again instead of adding another.

### With Fleet 4

- Every message gets your project's note and your rules for that kind of work, and they come back after a summary or a
  change of engine. The project is found by what you call it.
- Helpers run on a model for their job, never a dearer one than the chat's, and the screen names a model only once the
  engine has said it.

### Removed

- The second memory service. Your notes, skills and earlier runs are searched as before.
- “Keep for every agent”, the automatic trust for a `fleet` tool server, and `GET /api/memory/search`, which nothing used.

### Fixed

- Dictated text lost letters in a long chat. 900 letters now stand there in 0.4 s with none missing.
- A pasted picture no longer takes what you typed while it was being read.
- Enter in the search waits for the words said in your runs and opens the first hit.
- `scripts/update-live.sh` no longer needs the Rattle compiler while the core is the same.

## [0.15.0] — 2026-12-27

### Added

- **Universal ACP v1 engine bus & persistent daemon.** Added native ACP adapters (`opencode`, `codex`, `gemini`, `pi`, alongside `fx` and Claude Code) with `box-acp.ts` tmp-overlay/isolated bwrap mounts (host `~/.gemini` never mounted), live ACP quota/effort probing, and persistent `packaging/fleet-ide.service` systemd user unit.
- **Voice-first intake, OSS scout & 4+2 Code-Mode MCP gateway.** Added Effort × Merge-Danger zero-FP intake classification, compact 4-line Task Spec synthesis, workspace-confined OSS/MCP baseline vetting (`oss_scout`), and a declarative JSON Code-Mode gateway (`tools_search` + `tools_run`, zero `node:vm`/`eval`) reducing MCP schema overhead by ~95% with `fleet` auto-trusted.
- **3-tier hybrid memory & event-triggered online RSI.** Added local `node:sqlite` FTS5 memory/skill indexing (`vault/archive/` excluded) and live Hindsight episodic recall/retain (`/api/memory/*`), plus zero-timer event-triggered RSI with passive friction capture, ACE working notes & counted bullets, falsifiable AHE manifests, 7 RRSI anti-memorization regularizers, and 1-click revert (`/api/learned/:id/revert`, `/api/learned/trigger`).
- **Worktree-isolated dynamic swarms & wrap-up continuity.** Concurrent sessions on committed git repos automatically isolate inside `~/Work/scratch/worktrees/`, dynamic swarms use By-Job cross-family routing and a JSONL swarm board (`/api/sessions/:id/swarm*`, `/worktree/*`), and `"wrap up"` suppresses new checks/splits, merges proven worktree changes, and preserves `[Continuity]` + `WRAP-UP PINNED` across `/compact`.
- **Progressive-disclosure IDE drawers & zero-project start.** Added on-demand Files (read-only + secret masking), boxed Terminal (SSE + exact-PID stop), Preview/Artifacts, and Git/Worktree drawers (`Ctrl+B`, ``Ctrl+` ``, `Ctrl+Shift+G`, `Esc`), immediate Model/Effort/Mode pickers on `NoRunView` with smart quota-aware default selection, and live Memory Hindsight search + Fleet swarm board cards.

### Fixed

- Hardened `oss_scout` local vetting to reject paths outside the active workspace and secret directories, hardened single-tool Code-Mode argument sanitization, fixed vault `.md` notes routing into `POST /api/projects`, returned HTTP `400` on invalid/outside-home project folders, fixed `TRIVIAL_ACK` prefix false positives (`Node.js`, `Okta`, `Normalize`), and raised live Hindsight recall timeout to 5000 ms.

## [0.14.0] — 2026-12-25

### Changed

- **Helpers only where they win.** One agent does each job by default; the app, not the model, decides when a helper joins. Stolos can bring in a fresh reviewer when a big job is ready to be checked, and split a job only when the request lists truly separate parts. On the ten measured jobs, solo was 7 of 10 completely right with 28 of 31 checks in 2,661 s, and the app's helper was 6 of 10 with 28 of 31 in 4,228 s, so both helper decisions stay off by default. On Claude, the read-only roles (scout and reviewer) lose Bash and get only Read, and their role text says they cannot run commands or edit. Step 1 of item 36.
- **Helpers come in only by measured numbers.** A helper joins a big job or a split only when the app's own measured record for that job shape shows a helper beat solo (more jobs ended clean (VERIFIED or ANSWERED), not slower, on at least three real runs each side). The record lives in the data folder as `helper-record.json`, is tallied from finished turns, survives a restart, and starts with every new project; with no winning record the job stays solo. The `FLEET_IDE_HELPERS` switch is gone. Step 2 of item 36.

### Added

- **NVIDIA NIM and OpenRouter `:free` models.** OpenRouter `:free` tool-capable models are now kept (and reserved before the 80-model cap), NVIDIA NIM (`nvidia-nim`) is supported as a free hosted chat connection with chat-completions key validation, and the daemon falls back to standard environment variables (`OPENCODE_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`/`NGC_API_KEY`) when no keyring/file key is stored. Withdrawn-model notices now name the withdrawn model rather than the whole service.
- **Explicit compact re-picking.** After an explicit context compaction (`Session.compact()`), the next user message re-picks fitting skills, notes, and lessons through the same picker used on handover.
- **A free model that goes away is replaced by itself.** When the free model in use is withdrawn, refuses or stops answering, Stolos moves the same turn to another free model of a connected service and says in one line which model it moved to. It never falls back to a paid or metered model (ChatGPT, Claude, or a non-free OpenRouter or OpenCode Go model), and with no free model left it stops cleanly and says so. Lesson and learning-result records name the model and service they came from, a retest on a new model starts from that model's own score, and scores from two different models are kept and shown apart, never added together as one number. Item 38.
- Idle practice now tries fading lessons again on their saved real job on a free connection and keeps or drops them on the result, stops quietly for the day when its free limit is used up or a free service refuses, and shows the last practice and what it kept or dropped in one quiet line in the Memory tab. Step 5 of item 35.
- A lesson proved on real jobs in two projects now applies in every project by itself and names both projects in the Memory tab. A lesson that is really a check, a skill, a small tool or a helper role becomes that thing in the project instead of a line in every message, only when it does at least as well on the lesson's own real job without the line. Step 4 of item 35.
- A kept lesson now rises and fades by use, drops itself when it hurts the job, and is tried again on a real job before it is trusted after the model changes. A lesson that fades or drops shows its reason in the Memory tab where it was listed. Step 3 of item 35.
- Learning now comes from more than one-line rules corrected at the first request: a correction of any request in a run teaches, and so does work that proved itself when a check failed, the agent fixed it, and the same check passed (the lesson keeps what made the fix work). Runs on Claude, ChatGPT and other engines teach the same way on a free model when the evidence is there. Lessons on the same thing merge into one better lesson, and an edit changes one entry while the rest stay as they were. Step 1 of item 35.
- Mid-job, the agent can search his past runs, project notes, lessons and skills with the same picker and index that offers things beside a message (`mcp_stolos_search`), and it gets up to three results with where their text is. The search is logged like an offer (stage "search"), so later steps can learn from it.
- When a long run is summed up for a new or resumed engine, the picker picks again from the run's requests and keeps the fitting skill, note or lesson at the end of the summary, outside the length cut, without growing the instructions. That pick is logged too (stage "summary"). Step 3 of item 34.
- One local picker reads each message and offers up to three fitting skills, project notes, lessons, past runs, connected tools and helper roles by words and meaning, with Fleet's word patterns as a hint. It logs what was offered, what was opened and how the job ended. Step 1 of item 34.
- The picker now puts a fitting skill ahead of a wide project note, corrects one-letter typos in its words, and name-matches a note whose name starts with "untitled". On his 60 real messages the fitting item is in the first three 90% of the time (36/40), and it offers nothing on all 20 messages that need nothing.
- Older lessons that Fleet pushes out of its 12-line list are kept in `lessons-archive.md`, so the picker can still offer them without adding them to every message.
- Fleet's skill note is no longer cut off by its 500 ms limit when the router waits on skill updates: the note skips that wait, and the refresh runs in a separate background call.
- Skill roots match what fx 0.0.21 reads (`~/.fx/skills`, `~/.agents/skills`, `.fx/skills`, `.agents/skills`). Skills found in old folders (`.claude/skills`, `.codex/skills`, a bare `skills/` and the other old roots) are not counted as loadable, but the picker still offers their text and path, and Claude Code still gets them.

## [0.13.0] — 2026-12-23

### Runs that finish by themselves

- If Stolos stops or the computer restarts in the middle of a job, Stolos comes back by itself and the job goes on once in the same turn. It looks at what was already done and keeps your words that the agent never got. A second stop, Stop, or a turn left waiting for more than half a day still ends as stopped.
- A request that names no file no longer wanders. The agent takes a short look, then changes the most likely file, answers, shows a short plan or asks one short question. If it still does nothing, Stolos stops it with a plain line instead of leaving it "Working".
- Stolos no longer stops a turn that is still working at two minutes. The stop waits for a long quiet spell with no tool running, and a question waits while a tool runs.
- The start screen finds the folder your words name. Words that name no project start a run in an empty folder of its own, listed under "No project".
- The start screen offers the next step of the project, taken from its notes, beside the last run.
- When a plan you use is used up, the same turn moves on to another service or the free model, with one line in the chat. You get a card only when a paid plan is the only one left or all are used up.
- A request that starts with a skill or command name stays in force through a long run and a summary. Another one replaces it; "normal mode" or "stop NAME" ends it. Your OpenCode commands now sit beside your skills when you type a slash.
- The right skill is suggested beside your message by itself, so you do not have to type it.
- Your browser, Blender and Fleet tools from OpenCode work inside Stolos. A run asks once at first use, and Settings keeps Ask, Always or Off for each one. Pictures show in the work line and open big on a click.
- In "Whole computer" mode, programs a run started in the background now end with the run. Programs the run did not start stay.
- Two updates of the installed app at the same time no longer get in each other's way: the second waits. A second copy of the app takes the next free port.

### Wrong answers about its own checks

- When a project check fails or needs something that is not installed, the result says so. A passing smaller check no longer turns it into "Done and checked". A missing Python module says the check could not run here and gives the one command to install it.
- Python packages you installed for your own user now work in project checks inside Stolos, so a check that needs them can pass.
- The same failing or unrunnable check is asked to run once only, and a shell check that repeats gets one word from Stolos to stop.

### Lost or hidden work

- After a crash or a killed turn, the result lists what changed since the turn began, including ignored deleted files. Undo brings them back and leaves files you changed after Stolos had stopped alone. The app answers at once while it recovers, and a message sent to the run waits.
- A long list of pictures no longer stops at six without a sign. Up to 60 show at once, a button opens the rest, and any pictures past the limit are named as not shown.
- A wide table shows there is more to the right with a fading edge.

### Speed

- Jobs finish instead of being cut off while they are still working, and a one-line request no longer spends minutes reading without making a change.
- The full 18-job replay on the free model now finishes far more jobs completely right, and passes almost every check, where 0.12.0 lost many of them.

## [0.12.0] — 2026-12-22

### Added

- **Your Claude models, on your Claude plan.** With Claude Code installed and signed in, Opus, Fable, Sonnet and Haiku are
  in the model list, and Settings shows how much of the plan is used. Stolos starts your own Claude Code in its box and
  never sees the sign-in. Cards, checks, helpers, Undo, Stop and new words in the middle of the work are the same as with
  every other model. An API key is never used.
- **A run can change over to any model, whichever program runs it.** The new one is told what was said and done so far.
  The same happens when a saved conversation is lost; until now it started with an empty head.
- `npm run copy -- DIR` starts a second app to try things in, with its own port, data and notes and a
  free model. The way described before used the notes folder of the installed app.

### Changed

- **The screen answers at once, and glides.** Your message stands in the chat the moment you press Enter;
  before, it waited for the server. If it cannot be sent, the words are back in the message box. A reply
  flows in evenly instead of jumping line by line, and never shows a bare `**` or half a table row. The
  side panel, menus, dialogs and everything that unfolds come and go softly, and the rows around them are
  pushed, not thrown. Search and everything done by key stay instant. With reduced motion nothing moves.
- Stop, Undo and "Check now" say at once that they were heard. Stop could take seconds to show anything.
- **Nothing you say gets lost.** When you stop the work before a message reached the agent, or the agent, the model
  service or Stolos itself goes down in the middle of it, your words go along with your next message; until now the
  agent never heard of them. What you type just as the work ends begins the next piece of work instead of coming back as
  an error.

### Fixed

- "Check now" shows that the check runs, and it can be stopped. Until now nothing on the screen said so.
- Closing what you opened leaves the line you clicked under the pointer. It used to jump.
- Changing to another run no longer shows an empty screen for a moment.
- A double or triple click counts once on Send, Undo and the answers of a card. The further clicks used to hit what had
  taken the button's place: the yes to Undo, or a card you had not read.
- When the connection breaks just as you send something, it is not done twice.
- A key that a model service turns down is named as the reason, with the way to Settings.
- `__some_name__` and `***both***` are drawn as they are everywhere else, marks inside marks too, and `2 * 3 * 4` is no
  longer in italics.
- By keyboard you keep your place. After you answered a card, pressed "Check now" or went to the newest message, the
  cursor was nowhere on the page.

## [0.11.3] — 2026-12-22

### Fixed

- The "Next" offers on a new run's start screen show plain words. They showed the note's stars, code
  marks and link targets. A click still writes the point as it stands in the note.
- "New run" opens the blank run a project already has instead of adding a second one to the list.
- A run from before 0.11 no longer says that your last request changed no files. Its changes were
  never listed, and the Changes tab says so.

## [0.11.2] — 2026-12-22

### Added

- **A used-up plan does not stop the work.** The same turn goes on with another ready model by itself
  and one line says which one. It never picks a model that costs money per use. With nothing left to
  switch to, the "Plan used up" card stays. Your default model is not changed.
- A new run's start screen offers up to two open points from the project note's Next section, after a
  failing check and an unfinished plan and before the last run. A click writes the point into the
  message box without sending it.

### Changed

- **Big folders start at once.** The first look at a folder with gigabytes of pictures took minutes and
  as much space again. Now code and text are always stored, then the smallest other files up to 500 MB,
  and it starts when you add the project. A project of 13 GB answers after seconds instead of minutes.
- A folder with too many files to follow, such as a whole home folder, is refused in words when you add
  it. It would have filled the disk.
- When only documents, pictures, sound or video changed, no test suite is started, and the answer ends
  with "Done" instead of a warning that nothing was checked.
- Taking a project off the list frees the space its snapshots used.

### Fixed

- **A big new file counts as a change.** When the agent made a file over 20 MB, a film for example, the
  answer said that no files had changed. Such a file is now listed, and Undo says that it leaves it.
- "Check now" kept no note that another run had worked in the folder, so Undo could have taken back
  that run's work too.
- A server the agent started stays when you look at another run. It ended the moment you switched,
  also when its page was open.
- A text file with a pasted key, such as `site-key.txt` or `my token.txt`, is hidden from the agent
  in the project too, and never stored in a snapshot.
- Git files the agent may not plant (`commondir`, `config.worktree`) are removed while the box runs
  even when one is a folder that is still being filled. It could stay until the end of the turn.
- A first message no longer says that an earlier context was lost when there was none.
- A wide table fades the edge where columns are hidden, so it shows that there is more sideways.
  The fade goes at the end and when everything fits.

## [0.11.1] — 2026-12-22

### Fixed

- A run on ChatGPT gets its short title back once the first answer is there. 0.11.0 kept the first
  words of the request. A title you gave yourself is never replaced.
- A new run names its model before the first message, not just "Model".
- ChatGPT models have readable names, and a new file no longer shows "−0".

## [0.11.0] — 2026-12-22

Rebuilt from the inside. The app no longer guesses from the text of a command what it will do: the
agent works in a sealed box, and Stolos looks at what really changed.

### Added

- **A deleted database is no longer silent.** When a turn removes a file Git ignores or one over
  20 MB, the turn says so and Undo brings it back from a private copy taken before the turn. Not
  covered: dependency, build and cache folders, more than 5,000 such files, big files where the disk
  cannot make free copies (they are named only), and an ignored file that was rewritten rather than
  deleted.
- **The sealed box.** In Auto the agent works without a question, because it can only change the
  folder you picked. Files that look like secrets are hidden from it. When a job needs something
  outside, you get one card with the exact command, and one yes runs it once.
- **Helpers you can watch.** The main agent can hand parts of a big job to helpers. The side panel
  shows the steps, who works on what, and what waits for you.
- **Drawn answers.** A reply can hold a chart, a table, steps, a comparison, a diagram, pictures, a
  page from the project running in place, choices, or a form. A click or a sent form is your next
  message. Pages run sandboxed and can reach only their own project's files and the internet.
- **Open what it started.** A click on a local address in a reply opens the server the agent started
  inside the box. The box stays while that server runs, for up to 8 hours after your last click. Needs
  a passt that comes with `pesto`.
- **Practice.** A request you had to correct is repeated later on a copy of the project, without
  internet and only while nothing else runs. A judge that does not know which attempt it sees decides
  what came out right. A rule is kept when that is so with it and not without it, and is then sent
  with every message in that project. The Memory tab shows
  each rule with its numbers and can forget it; Settings switches practising off.
- **Notes.** The agent writes what the next one should know into the project's note in your notes
  folder, and you can keep a line for every agent.
- **More model services.** Connect OpenCode Go or OpenRouter with a key in Settings, next to ChatGPT
  through `fx`. The key stays in your system keyring and never enters the box.
- **A check that knows what was already broken.** The agent runs tests through Stolos and is told
  which failures are new since its change and which were there before.
- **Questions in one place.** When a choice is yours, the agent asks it on a card and waits.
- `npm run work` lists what went wrong in your real runs, from the app's own log.

### Changed

- **The screen** is a chat with the main agent on a sheet of its own and one side panel (Fleet,
  Changes, Memory) that comes by itself when a job has a plan or helpers. Graphite and paper, light
  and dark, with the pixel crew as the one bright thing. The crown stands without a box.
- **The window** is a Chromium app window. The Python and WebKitGTK window is gone.
- **One result line per request:** done and checked, not checked, failed, failed before too, stopped
  or answered. "Done and checked" needs a check that passed on exactly the final files.
- **A second run in the same folder** waits for the first and asks whether to start anyway. Started
  anyway, both results say that the other run's changes are in them.
- **Changes, diffs and Undo** come from private snapshots before and after each request, whatever
  command made the change. Undo leaves alone what you edited afterwards.
- The Rattle core decides only the result word and whether an approved command may run (292 lines,
  was 2,718).

### Removed

- The rules that judged shell commands by their text, and the approval tiers built on them.
- The file browser and content search of the old screen, and its GTK window.
- Undo for requests made before this version. Those runs stay readable, with their result lines.

### Fixed

- A failing test suite was read from the end of its output only. With a long list of old failures the
  agent was sent back to repair tests its change had not touched.
- An engine that ended while Stolos was writing to it took the whole app down with it.
- Addresses in a reply were not links, and code that holds backticks was drawn in pieces.
- Without internet, or while the model service fails, a run showed "Working" for ever. It says so
  after a few seconds and ends after a minute and a half with what to do.


## [0.10.0] — 2026-12-21

Faster runs and stricter approval for shell writes.

### Changed

- **Faster runs.** Clear small tasks take a shorter path with fewer model rounds, and the files
  named in a request are preloaded. The real use suite went from 169.6 s to 102.3 s, with 10 of
  10 tasks done, 3 clicks unchanged and 7 VERIFIED.
- **Shell writes with redirects now ask.** Shell steps that write with `2>`, `&>` or `>|`,
  `find -exec`, `git clean -f` and `truncate` are now one-way. They always ask and show a one-way
  receipt. Safe `2>&1` and appends inside the workspace stay click-free.

## [0.9.0] — 2026-12-21

Permission modes, autonomous continuation, automatic checks and a real use suite.

### Added

- **Permission modes.** Ask asks before edits and one-way steps. Auto, the default for new runs,
  runs reversible edits, checks and snapshot-backed shell writes without a prompt, and asks only
  before one-way steps. Full access runs every step without a prompt and records each step's tier
  (`auto_approval reversible`, `auto_approval one-way`) in the receipt. Undo covers every
  snapshot-backed step in all modes. The composer shows the mode and the approval card shows what
  the grant covers.
- **Autonomous continuation and repair.** A run can start up to three more steps on its own with
  a quiet `Continuing:` line and a Stop control. When a check fails, it can repair up to two
  times, and each repair is its own receipt step with the previous attempt's output.
- **No more limbo.** An edit finishes its check automatically in Auto and Full access, or ends
  `UNPROVEN` with "No check found, so this edit is unproven." and a Run check button. Read-only
  probes cost no click and never appear as edits.
- **Real use suite.** `scripts/use-suite/` runs ten tasks with real `fx` and records time,
  approval clicks, proof state and whether the work was done. The baseline in
  `.factory/USE_SUITE.md` is 183.4 s and 5 clicks before, 169.6 s and 3 clicks after, with 10 of
  10 tasks done.

### Changed

- **Approval card labels follow the grant.** A check-only card names check commands and no longer
  says "edits".
- **README cut to install and use.** Longer detail moved to separate pages under `docs/`.

## [0.8.0] — 2026-12-21

Undo per turn, and quieter skill warnings with failed commands named in the proof summary.

### Added

- **Undo this turn.** Each turn that changes workspace files shows **Undo this turn** with the
  file count. Stolos saves the workspace state at turn start (non-secret regular files up to
  2 MB), finds every workspace file the turn changed (including files written or deleted by
  approved shell commands), and restores them all in one action. A file deleted outside the
  workspace, changed outside the app, now a symlink or folder, secret, or too large or
  inconsistent is named as not restored. A partial undo says "Partially undone" and never reads
  as fully undone. The result updates the turn receipt (`undo status` / `undo restored` /
  `undo not_restored` lines), the proof card and the Changes list, and stays after a reload.
  Turns with no file changes show no undo control. Per-file snapshot restore stays.

### Fixed

- **Broken skill links show one plain notice.** A broken skill link warning from `fx` becomes one
  plain notice naming the paths. Each path shows once across turns, runs and reload. Real skill
  loading errors stay visible.
- **A failed command is named in the proof summary.** A turn with a failed shell command ends
  `NOT VERIFIED` with the command in the one-line summary, for example "The command `false`
  failed. The edit is still applied." The receipt is unchanged.

## [0.7.0] — 2026-12-21

Honest proof outcomes, a safer update path and a neutral note for unusable check plans.

### Added

- **Shell command results in receipts.** Every shell edit line in a receipt now records the exit
  code and outcome (`ok`, `failed` or `unknown`), and read-only probe lines do the same. A turn
  whose last shell command fails ends `NOT VERIFIED` with the failure named in the summary.
- **Late done contracts.** A valid done contract that arrives after the first edit is kept as a
  late contract (`contract_late yes`). Stolos runs its check commands against the final edit
  instead of dropping the turn to `NEEDS_CHECK`.

### Changed

- **One-way and mixed turns end honestly.** Successful mixed edits with a one-way approval, and
  successful generic one-way shell commands, end `DONE` with every one-way approval named in the
  receipt when nothing can be checked. When a check applies, the turn stays neutral with **Run
  check**. A failed check never ends `DONE`.
- **Update script rebuilds proved binaries.** `./scripts/update-live.sh` runs `npm run core:prove`
  after the web build and before the daemon restart. If the prove fails, the script stops with one
  clear error line and leaves the daemon on its current build. It prints the gate and policy
  binary hashes at the end.

### Fixed

- **A failed command never ends `DONE`.** A turn with a failed shell command ends `NOT VERIFIED`
  with the failure named, never `DONE`.
- **Unusable check plans show a neutral note.** A malformed or invalid done contract falls back to
  the neutral unchecked note with **Run check** and the summary "Edit applied. The model's check
  plan was unusable." The parse error stays in the receipt as `contract_invalid`.
- **Approved outside-workspace deletes end `DONE`.** An approved one-way delete with nothing to
  check ends `DONE` ("Done and recorded, nothing to check.") with the approval named in the
  receipt, not `NEEDS_CHECK`.

## [0.6.0] — 2026-12-21

Answers from recent run history and quiet read-only shell probes.

### Added

- **Answers from recent workspace runs.** A new run gets a short record of the last changed
  runs in the workspace, inside the existing bounded run-history block. The record tells the
  agent to answer questions about past work from it without reading files or running commands,
  unless the answer needs current content; for example, it answers "what did we change last
  time" from the record.
- **Read-only shell commands run without a prompt.** Exact allowlisted forms of `git status`,
  `git diff`, `git log`, `ls`, `cat`, `grep` and the other commands in `server/src/read-only.ts`
  run without a prompt and leave a receipt line naming the rule, for example `read-only: git diff`.
  Anything that writes, redirects, chains or is unknown still asks one by one. A turn's B40 batch
  grant also covers these runs and records `batch_approval`.

## [0.5.0] — 2026-12-21

Proof you can trace, safer autonomy and a quieter unchecked-edit state.

### Added

- **Proof links to exact replay events.** New proofs, receipts and done-contract verdicts record the diff, check, approval and baseline events they came from. The proof sheet shows **Replay evidence** links that open the exact diff, check or approval in the read-only replay view; older proofs without evidence fields render unchanged.
- **Done contract proof before edits.** A turn can declare one to three observable criteria with exact check or artifact evidence and the user's request wording, with baselines captured before the first edit. The proof sheet shows the contract, baseline, evidence and verdict first, and the gate reports `VERIFIED`, `NOT VERIFIED` or `INCONCLUSIVE` from real evidence.
- **Neutral unchecked-edit state and one-tap Run check.** An edit with no check after it now shows a quiet \"Edit applied, not checked yet\" state (heading, plain copy, neutral stamp styling) instead of a warning, while the gate record keeps the honest `NEEDS_CHECK` verdict. **Run check** runs the done contract's check command when present, otherwise the project's detected default check (package scripts, Cargo, Go, pytest or Node tests), shows a running state, records the real check event with replay links, and updates the turn proof to the real `VERIFIED`, `FAILED` or contract verdict; when no check can be found, the sheet says so in one line and shows no button that does nothing. The gate classifier, policy and approval flows are unchanged.
- **Risk-tiered autonomy.** Every permission action carries a door class: `reversible` or `one-way`. A reversible approval card lists the turn's files and offers **Approve reversible edits for this turn**, which auto-allows the remaining reversible edits and known checks in that turn only; one-way doors (deletes outside the workspace, force-push, publish/deploy, external messages, credential access, destructive migrations, read-only shell/tools and any unclassifiable shell command or unsafe write/exec flag) always ask one by one with a plain one-line reason. Every auto-allowed edit or check writes a receipt line naming `batch_approval`; turns without a grant keep their previous receipt shape. `fleet-policy` v2 returns the door class and reason alongside allow/deny and always/once, with the legacy v1 protocol and old records still supported.
- **Evidence-linked Retro lessons.** Runs capture structured lesson proposals automatically when they end, each tied to a real session turn and proof, receipt or `file:line`. A small Lesson inbox shows proposed lessons newest first with evidence links, one-click Accept and Reject with a short reason. Accepted lessons write one line each to `lessons.index.md` (hard cap 50 lines, about 2,000 tokens) loaded at session start; full bodies stay in `lessons.json` and load on demand. A lesson seen in two or more separate sessions proposes a check or policy rule without installing it. Existing hand-edited `lessons.md` prose stays readable and unchanged.

### Repository

- Commit trailers are gone from the published history, and Dependabot now handles security alerts and security updates only. Routine dependency bumps stay in normal factory PRs.

## [0.4.0] — 2026-12-20

Visual restyle, honesty, safety, accessibility and layering changes merged since v0.3.0. Release
checks: 267/267 unit tests pass locally with proved Rattle binaries (265 pass + 2 skipped in CI),
typecheck, build, role coverage, e2e 62 checks and a seeded render-check pass; design check
baseline is 2 findings.

### Added

- **Optional local real `fx` smoke.** `npm run smoke:fx` starts an isolated daemon on a free loopback port, sends one no-tool prompt to real `fx` with a temp workspace and empty temp vault under `~/Work/scratch`, requires `end_turn` and `idle`, skips cleanly when `fx` is missing or not executable, and never runs in CI. The first local run on 2026-12-20 passed with `fx 0.0.21` (PR #98).
- **Configurable vault memory path.** Settings → Method → Vault path saves `vaultPath`; `FLEET_IDE_VAULT` and the default `~/Work/vault` are supported, with saved setting > env > default. Absent files are omitted instead of showing placeholder text, and a configured path that is missing, unreadable or unsafe fails the run with a visible error (PR #96).
- **Policy source label.** Permission decisions carry `source` and an optional `policyHash`; the run header shows `Policy: Rattle core · <first 8 hex>` or `Policy: mirror` when a decision is recorded. The label fits one 24 px meta row at 390 px (PRs #57, #62).
- **GitHub issue forms and expanded PR template.** Added bug and feature issue forms plus `config.yml` contact links, and expanded the PR template with checks, task, docs, screenshots and factory-record items (PR #66).
- **Design guardrails and checks.** Added `docs/DESIGN.md`, ADR 0012, `npm run design:check` (Impeccable baseline 2 findings) and `npm run design:label-check` for the 390 px policy label (PR #62).

### Changed

- **Full unslop UI pass.** Removed Kairos glows, background grid, ambient washes, uppercase tracked mono labels, neon mint buttons and `KairosVisuals`; moved to neutral graphite Night Press and neutral paper Day Press, monochrome ink primary buttons, one restrained teal accent (`#0d7468` light / `#3bc4ad` dark), 4 px spacing, 36 px sidebar rows, flat proof stamps and no proof card-in-card. Refreshed the four `docs/images/run-*.png` screenshots and recorded ADR 0011 superseding ADR 0010 (PR #54).
- **Settings now shows the real daemon address.** `/api/state` includes the listening host and port, and Settings renders `host:port` instead of the fixed `127.0.0.1:4780` (PR #50).
- **Settings copy names Day Press and Night Press.** Theme labels are System / Day Press / Night Press, and the permission-mode copy now states that Ask asks before file edits through Stolos, Auto and Full access skip those file edits, and shell approval follows `fx` permission requests and Stolos policy (PR #94).
- **README and GitHub presentation.** README is rewritten in first-time order with defined terms, screenshots and diagrams; four real screenshots and `social-preview.png` are committed (PR #46).
- **Phone run header is compact.** At 390×844 the header measures 135 px (was 291 px header / 339 px with the top bar), while desktop layout is unchanged (PR #48).
- **Right rail and docs describe solo runs.** Removed the delegate label heuristic and count; the right rail shows `Skills` and "Solo run. Stolos runs one agent per run and does not create subagents." README and GLOSSARY state solo runs and the three inbound ACP methods (PR #100).
- **Unknown ACP `session/update` variants are visible.** Unknown variants now emit one `warn` notice per variant per runtime episode through the existing event log path: `Unknown ACP session/update variant "<name>" was ignored.` Known variants are unchanged; other inbound ACP requests still get a method-not-implemented error (PR #100).
- **`fx` login guidance is honest.** Start page, README and INSTALL state that Stolos checks the `fx` binary exists and is executable, login belongs to `fx`, and a logged-out run fails with the `fx` login error. The missing/non-executable warning stays gated on `fx.ready === false` (PR #98).
- **Base UI is the one primitive base.** Collapsible, dialog and controllable state moved to Base UI; the three direct Radix packages were removed from `web/package.json` and the lockfile, with no visual change (PR #63).
- **Async Rattle bridge calls.** Gate and policy kernel calls on runtime paths use async spawn with the existing 5 s / 8 s timeouts, so a slow kernel no longer blocks HTTP or SSE (PR #64).
- **Bounded log reads and search.** Compacted event logs use a stat-validated cache with bounded caches, and search reads the last-N events needed instead of parsing whole logs on every request (PR #55).
- **Slow SSE clients are capped and reconnected.** Per-client queued bytes are capped at 1 MB; at the cap the server unsubscribes and closes the slow response, and the client reconnects and resyncs state (PR #56).
- **Structural cleanup across server and web.** Project read routes moved to `routes/projects.ts`; shared tool-input and search-snippet modules hold identical logic; engine context types have one definition; `AppScreenProps` went 53 -> 51; shared Marks moved to `components/Marks.tsx`; ProofDetail stays in `ide/` and receives a required `renderProof` prop from `Transcript` through `FleetThread` and `FleetCtx`, leaving zero `components/fleet/` -> `ide/` imports and three `ide/` -> `components/fleet/` imports. No behaviour change (PRs #67-#73, #102).
- **Test coverage expanded.** Added tests for Rattle timeout/non-zero/malformed fallbacks (PR #58), missing method/web-lib behavior tests (PR #61), real folder picker, Stop and steer browser paths (PR #90), and a zero fleet-to-ide import guard plus a type test for the required proof renderer (PR #102).

### Fixed

- **Search is reachable from an empty run.** The run-search trigger and All runs flow work with zero transcript items (PR #44).
- **All-runs proof snippets are readable.** Gate matches still include verdict, summary and raw receipt text, but displayed snippets use plain prose without raw receipt tokens (PR #51).
- **Background run/approval toasts are reliable.** Background action toasts stay visible for 10 s and the e2e opens the front live toast, fixing a detach race (PR #49).
- **Secret workspace roots are refused.** Project roots inside `.ssh`, `.git`, `.env*` and other secret directories are refused on add, load and read (PR #52).
- **Gate temp files are user-only.** Gate and policy temp directories/files use 0700/0600 permissions (PR #53).
- **Launcher stop works after nohup fallback.** `fleet-ide` records nohup pids, validates the daemon before signalling, falls back explicitly when systemd-run fails, and reports systemd/nohup/unknown mode (PR #59).
- **Path and permission robustness.** Final-component symlink swaps are refused with `O_NOFOLLOW`, malformed permission options are rejected before waiter registration, and steer waiters time out after 15 s and clean up on cancel, close or exit (PR #60).
- **State load/save cannot lose saved workspaces.** Only `ENOENT` loads empty state; other read errors leave `state.json` untouched. Failed saves stay dirty and retry with bounded backoff (PR #75).
- **Daemon shutdown reaps the `fx` child.** Shutdown awaits child exit with a referenced SIGKILL grace, and `probeFxVersion()` uses the same escalation; normal stops stay prompt (PR #76).
- **Approval resolution survives races.** Close, cancel, connection exit and reconnect during slow policy settle once, emit one cancelled result when appropriate, and never write through a stale connection (PR #77).
- **Gate events stay in turn order.** Per-session gate classification and emission serialize in turn finish order, so a slow gate cannot overtake a later proof (PR #78).
- **Proof cannot be forged or hidden.** ACP tool kind/name are sanitized, receipt fields are escaped tokens, pipeline and `||` writes are recorded, and only known verification commands count as checks (PR #79).
- **File I/O is safer.** Non-regular files such as FIFOs are rejected before reading, writes use a same-directory temp file with mode preservation, same-inode checks and atomic rename, and snapshots come from bytes read at approval/execution time (PR #80).
- **Phone composer controls do not overlap.** At 390×844 model, Stop and Steer no longer overlap and get 44 px phone targets; desktop classes are unchanged (PR #82).
- **Dialogs and phone sheets contain focus and scroll.** Shared dialogs and the phone drawer trap focus, inert the background, restore focus to the opener, and keep Proof/Files/New run content reachable (PR #84).
- **Local secrets and data files are tighter.** `.config/gh` paths are refused; data directories use 0700 and state/log/compaction/snapshot/fx-log files use 0600 (PR #86).
- **Dropped event logs are visible and lessons are bounded.** Append failures set `logs.incomplete` in `/api/health` and `/api/state`, emit a live warning notice and persist a recovery notice; the lesson helper has a 15 s timeout, SIGTERM/SIGKILL cleanup and a 1 MB output cap (PR #88).
- **Fresh checkout shows a setup page.** A missing or unusable `FLEET_IDE_WEB` serves 200 setup HTML at `/`, 404 for other paths, and 403 only for escapes under a real root (PR #92).
- **README and docs match shipped behavior.** Corrected shell-edit undo limits, `curl` requirement, CI triggers, Origin rules and setup page wording (PR #92), plus stale Rattle/paging/split status (PR #65); Settings theme and permission copy (PR #94), vault path docs (PR #96) and `fx` login guidance (PR #98) also match the code.

### Docs

- **User and contributor docs refreshed.** README quickstart, limits, screenshots and diagrams; `INSTALL.md` for agent and manual installs; `GLOSSARY.md` solo-run and ACP entries; `AGENTS.md`, `CODING_STANDARDS.md`, `CONTRIBUTING.md`, `SECURITY.md` and ADR notes updated to match the shipped code (PRs #46, #65, #92, #94, #96, #98, #100).
- **Factory records and release hygiene.** README/INSTALL setup and CI wording matches the code (PR #92); the PR template and bug report form now carry the current 0.4.0 test counts and version placeholder (this release); wiki stays off, issues on, homepage empty and topics unchanged per D-14 (PRs #46, #66).

## [0.3.0] — 2026-12-20

Maintainability splits, measured performance work, cross-run search and the first proved Rattle
policy kernel.

### Added

- **Paged session replay.** Long runs load the newest 300 compacted events first; **Load earlier
  history** fetches older pages through `GET /api/sessions/:id/events?before=&limit=` (max 1000).
  Early `commands` lists and latest `usage`/`config`/`gate` metadata travel as `metaEvents`, and
  an unbounded per-run live-event tail keeps recent events across page rebuilds. On a
  10,000-event synthetic run: events returned 10,000 -> 300, session API bytes 2,947,986 ->
  88,778, browser open 7,623 -> 2,082 ms, DOM nodes 505,565 -> 15,717, JS heap after GC
  852.7 -> 34.0 MB. `eventsPage` still reads and compacts the full log per request, so daemon
  RSS is not reduced.
- **Cross-run search.** `GET /api/search/runs?q=&limit=` and a **This run / All runs** toggle in
  the run search sheet; all-runs results group by run and open the selected run. Bounds: 8 hits
  per run, 5,000 events per run, 100 runs and 20,000 events globally, 24 KB text per event, 80
  array items, depth 6; clipping or omitted work sets `truncated`. Measured on 20 runs x 1,000
  events: common-term median 1.5 ms, no-match 6.4 ms. The browser suite now asserts the All runs
  flow (38 checks).
- **Rattle `fleet-policy` v1 (permission decisions).** `core/rattle/policy/policy.rt` reads a
  canonical tab/line request file and decides permission options; `server/src/policy.ts` is the
  TS mirror with bounded request serialisation (64 options, 512-char fields, 32 KB), user-only
  temp file, 5 s timeout, honest `rattle`/`ts` source labels and `/api/health` policy info.
  `server/test/policy-core.test.ts` holds a 16-case parity table; `npm run core:prove` builds
  `//:fleet_gate` and `//policy:fleet_policy` through Bazel proof rules, checks both parity
  tables and installs both binaries and theorems. Local proved policy binary sha256
  `cfdb2eed...`, theorem `da08432e...`; gate unchanged `5d251fdc...` / `87cc3773...`. Rattle is a
  research preview, not production ready, and its compiler, AnTT checker and unproved stdlib
  modules stay trusted; parity is tested, not proved.

### Changed

- Split oversized modules without behavior change: engine stages 1-2 (including turns,
  permissions, recovery, notifications and events), `App.tsx`, tools/shell, Dialogs, server HTTP,
  store, web run-view and UI kit (expandable/morphing dialogs); the unused `Dialogs.tsx` barrel is
  gone. All TypeScript modules are at or near 300 lines (`web/src/tokens.css` stays one token
  sheet; `server.ts` is 313 lines).
- Split the web bundle with `React.lazy`/`Suspense`: secondary dialogs, sheet bodies and the
  active-run shell load on demand. Initial main JS 1,075.79 -> 541.56 kB raw (334.38 -> 173.33 kB
  gzip), initial JS transfer 1,076,096 -> 541,866 B, FCP median 172 -> 76 ms and load median
  146 -> 53 ms on local loopback; total JS across chunks rises slightly (1,130,883 ->
  1,141,112 B raw) from chunk overhead.
- README rewritten to the repository standard (summary line, install, features, limits) and a
  new `INSTALL.md` for agent and manual installs; docs line counts, module maps and test counts
  now match the code (168 tests).
- CI pins `actions/checkout` and `actions/setup-node` to commit SHAs, drops persisted checkout
  credentials, and caches Playwright Chromium by `web/package-lock.json` hash; the install and
  browser suites still run on every job so a cache miss cannot hide a failure.
- `AGENTS.md` carries the shared repository standard and no longer names a machine path.
- Dependency audit: `npm audit` in `web/` reports 0 vulnerabilities.

### Fixed

- Loading earlier history no longer drops live events older than the 800-event buffer or loses
  early slash commands and usage/config/proof state on long paged replays.
- The desktop focus sheet can be dismissed programmatically after opening a cross-run search
  result; the phone drawer already could.

## [0.2.0] — 2026-12-19

Kairos visual restyle and Rattle backend plan release.

### Added

- Kairos visual system (ADR 0010): near-black Night Press and cool-paper Day Press themes with a
  faint token grid, neon mint/cyan and hot pink signal accents, small uppercase monospace
  headers, compact glow dots, thin curved and dotted arcs, radar visual on the start plate,
  context dot matrix and progress-ring glows, and an activity sparkline/arc in the run rail.
  Existing layout, controls, density and flat-surface rules are kept.
- Rattle backend plan (`docs/rattle-backend-plan.md`, ADR 0009, `core/rattle/README.md`):
  current `.rt` inventory (gate only), target module and interface boundaries for the Fleet
  backend, the React front-end protocol, build and CI cost, and the staged adoption order
  (`fleet-policy`, `fleet-receipt`, `fleet-coordinator`). Only the existing Bazel-proved gate is
  adopted now; further `.rt` runtime modules wait for a supported build and release path.
- Background run finish notices: a proof (`gate`) for a run that is not on screen shows a
  toast with the verdict, summary and an **Open run** action. Active-run proofs do not toast.
- Compact sessions sheet: on phones and narrow tablets, choosing a run, project or menu action
  now closes the sessions drawer.

### Changed

- Shell surfaces and the start plate use transparent backgrounds so the Kairos grid shows
  through, while the run header keeps its flat `board` band for edge alignment.
- Status dots in the sidebar, top bar and start plate now reflect daemon connection and `fx`
  readiness instead of always showing green; the context ring uses warning and error glow
  variants.
- Flat overlays: added a `--scrim` token and removed `backdrop-blur-xs` and hardcoded
  `bg-white/40` / `bg-black/40` / `bg-black/80` overlay colours; `.tone-raised` is now a
  flat surface.

### Fixed

- Unfinished agent tool steps (`pending` / `in_progress`) become failed with a clear reason
  when a turn ends, when the connection exits or closes, when a cancel grace detaches the
  engine, and when a daemon restart closes an interrupted turn. Replay no longer shows a
  forever-"Running" card beside an idle or interrupted header; receipts and gate verdicts
  are unchanged.
- Reopening the active run or reconnecting the daemon connection no longer wipes the
  composer draft or attached images for that run.
- The start plate no longer causes horizontal page overflow at 1024, 1280 or 1440 px, and
  stale palette comments were removed.

## [0.1.1] — 2026-12-19

Hardening and onboarding release. The v0.1.0 tag still carries the original
Apache-2.0 licence text; from v0.1.1 the project is MIT (see ADR 0006 amendment).

### Added

- Proof sheets for NEEDS_CHECK/FAILED offer a one-click follow-up prompt (prefilled
  in the composer); the telemetry rail offers Compact context at high usage.
- fx readiness reporting (`fx.ready` in state/health) with setup guidance in the start
  plate and sidebar when the engine binary is missing.
- Typed workspace paths in the folder browser (`/…` or `~/…`) for folders outside the
  home subtree.
- Persistent disconnected banner (composer blocked) when the daemon connection drops,
  clearing automatically on reconnect.
- CI: full-history gitleaks secret scan and the render-check product gate against an
  isolated seeded daemon; Dependabot groups npm minor/patch updates.

### Changed

- Removed 17 never-imported web dependencies (lockfile 572 lines smaller).
- Agent payloads are bounded at ingest: 16 MB ACP line cap, 200 KB tool-text truncation
  (tail kept for outputs so exit-status parsing is unaffected), 256 KB prompt cap,
  2 MB agent fs-read cap.
- Huge folder listings stop after the entry cap instead of resolving every entry first
  (40,000-entry folder: ~1.4 s → ~0.09 s measured); session-log reads are cached by
  file size+mtime.

### Fixed

- Launcher: a custom `FLEET_IDE_PORT` now reaches the window (it previously opened
  4780), python3 resolves from PATH, Node >= 26 is checked, and `stop` no longer
  claims success while the daemon still runs.
- A daemon started before `npm run build` now serves build instructions at `/`
  instead of a bare JSON 404.
- Agent file writes (`fs/write_text_file`) refuse secret workspace files in every
  mode, mirroring the existing read guard; snapshot restore refuses while a turn is
  running and rejects corrupt payloads instead of truncating the target file.
- State saves and session-log appends fail soft (logged) instead of killing the
  daemon on transient filesystem errors.
- Removing a run tombstones it during the close so a concurrent prompt cannot
  resurrect it; compact/rename/prompt can no longer interleave on one engine session.
- Composer drafts no longer leak across runs.
- Selecting a project with no runs opens a fresh run there instead of dropping back
  to the folder picker.
- Masked-exit compound shell commands (||, pipelines, negated commands) no longer
  count as checks, and secret-name coverage now includes token/wallet/seed/private
  credential-shaped data files.

## [0.1.0] — 2026-12-19

First public release. Fleet IDE is a local-first agentic IDE: a loopback daemon, an `fx acp`
engine per run, and a proof gate that only counts real verification commands.

### Added

- Three-column IDE screen (projects/sessions left, agent chat centre, context/proof/method/skills
  right) in flat Night Press / Day Press themes.
- Permission cards with diffs, working-folder display, and expandable full review previews;
  nothing is edited or executed before approval.
- Honest proof receipts: only verification commands count as checks (read-only inspection,
  navigation and file-mutating commands never do), no-op writes are not edits, and every turn
  leaves an inline proof card plus a receipt sheet (VERIFIED / NEEDS_CHECK / FAILED / NO_CHANGES).
- Proof-gate core in Rattle (`core/rattle/src/main.rt`) with a TypeScript mirror fallback;
  `npm run core:prove` builds the Bazel-proved verdict locally. Off the author's machine the
  mirror is used and labelled as such.
- Workspace files sheet (confined, hidden/secret-safe read-only preview), workspace content
  search, and run (transcript) search.
- Image attachments (PNG/JPEG/WebP/GIF, paste/paperclip) sent as ACP image blocks and replayed.
- Undo snapshots of edited files with confirmed restore from the Changes sheet.
- Run changes sheet grouping every changed file with its approved diff, including shell writes.
- Restart recovery (open turns/permissions closed honestly, monotonic event seq), idle engine
  eviction, event-log compaction for long runs, and cross-window removal broadcasts.
- Deterministic browser suite (`npm run e2e`, isolated daemon + fake fx) covering the full
  user path, plus the render-check gate for first-fold questions, spacing, contrast and controls.
- GitHub Actions CI: unit tests, typecheck, build, role coverage, and the browser suite in
  mirror mode (the proved core is a local artifact and is never claimed by CI).

### Notes

- The daemon binds to `127.0.0.1` only. Engine login belongs to `fx`; no credentials are stored.
- State lives in one folder (`~/.local/share/fleet-ide/`); there is no database.

[Unreleased]: https://github.com/cayleb-james2008/stolos/compare/v0.18.1...HEAD
[0.18.1]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.18.1
[0.18.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.18.0
[0.17.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.17.0
[0.16.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.16.0
[0.15.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.15.0
[0.14.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.14.0
[0.13.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.13.0
[0.11.1]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.11.1
[0.11.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.11.0
[0.10.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.10.0
[0.9.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.9.0
[0.8.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.8.0
[0.7.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.7.0
[0.6.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.6.0
[0.5.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.5.0
[0.4.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.4.0
[0.3.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.3.0
[0.2.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.2.0
[0.1.1]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.1.1
[0.1.0]: https://github.com/cayleb-james2008/stolos/releases/tag/v0.1.0
