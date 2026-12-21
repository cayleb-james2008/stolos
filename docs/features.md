# Features

## Review and undo

The **Changes** sheet lists every changed file. File edits made through the edit tools or the
file API carry the approved diff, and the previous bytes are snapshotted from the file as it is
read at execution time before the edit (files up to 2 MB), never from a preview before approval;
a rejected or no-op edit keeps no snapshot. A file snapshot can be restored from the same sheet.
Shell commands that write files appear as `shell` changes with no diff preview. Each turn that
changed files also has **Undo this turn** on the turn: one action restores every workspace file
from that turn, including approved shell writes, back to the state before the turn started, or
names the files it cannot restore (for example an outside-workspace delete) with the reason. The
turn receipt and the Changes list show restored files as restored and a partial result as
partially undone. Turns that changed nothing show no undo control. Turn undo baselines and results are saved under
`~/.local/share/fleet-ide/undo/` and removed with the run.

## Done contract

On a non-trivial edit task the method prompt gives the exact JSON shape and tells the agent to
send one `<done_contract>` block before its first edit:
`{"criteria":[{"criterion":"<observable result>","check":"<exact shell command>"}]}`, one to
three criteria, each with a short `criterion` label and exactly one `check` command or
`artifact` path. It also tells the agent to run its check after any later command that could
change files or state. Pure questions and tiny edits skip the block. If a model omits the label
but names a valid check or artifact, Stolos derives the label from it, and a stray closing tag
after complete criteria is tolerated; an explicit blank label or a malformed body is still
invalid. Stolos fills the user request from the exact turn message, captures check/artifact
baselines before the first edit, and reads the same criterion after the last edit. The run
header and proof sheet show the contract, baseline, evidence and verdict first; raw checks open
on demand. Turns without a contract behave as before. New proofs, receipts and contract verdicts
carry read-only replay links to the exact diff, check output, approval or baseline event; old
records without evidence fields render unchanged with no link area.

An edit with no check after it shows a neutral "Edit applied, not checked yet" state instead of
a failure; an invalid check plan shows the neutral unusable-plan note, and once a recorded check
passes after the edit the note says that check passed instead of asking for another check. When
the done contract names a check command or the project has a default check (for example
`npm test`), one tap on **Run check** runs it and shows the real verdict; when no check exists,
the sheet says so in one line. A successful outside-workspace delete approved one-way shows
"Done and recorded, nothing to check" and its receipt names the one-way approval; a check that
ran after it still decides `VERIFIED` or `FAILED` strictly. Any other successful one-way change
with no check keeps the neutral `NEEDS_CHECK` state with the note "One-way change approved; no
check ran after the last edit." instead of an unclear failure, and its receipt names the
approval and tier.

## Approvals and permission modes

When the engine asks for permission — before a file write or shell command — a permission card
shows the path, command, working folder and diff, and waits for your choice. Ask asks before
edits and one-way steps. Auto runs edits, checks and snapshot-backed shell writes on its own, and
asks only before one-way steps. Full access never stops to ask; it records each step's tier in
the receipt and keeps undo where it can snapshot.

Stolos launches `fx acp --permission-mode ask` and applies the run's saved permission mode
itself: read-only steps always run; Ask asks for reversible steps and one-way steps; Auto allows
reversible steps and asks only for one-way steps; Full access allows one-way steps too and shows
no approval cards. New runs and new sessions default to Auto; stored runs keep their saved mode.
The composer and the approval card show the mode when a card still asks. In Auto and Full
access, every edit and check carries an approval line with its tier (`reversible`, `read-only` or
`one-way`) and reason (`auto_approval`, `batch_approval` or `user_approval`), both in the receipt
and in the proof sheet. Receipts and verdicts mean the same in every mode; only the asking
changes. A failed check is still `NOT VERIFIED`. Undo covers snapshot-backed one-way steps inside
the workspace; steps that cannot be snapshotted stay not undoable, and the receipt names them.

A reversible approval card also shows the turn's file list, names the tier and reason
(`Reversible:` or `One-way:`) with the same plain words used in the receipt, and derives its
main button, one-line coverage text and Enter hint from what the grant covers in this turn: an
edit or mixed turn keeps **Approve reversible edits for this turn**, covering reversible edits,
checks, and inside-workspace shell writes with an undo snapshot for the rest of this turn; a
check-only turn uses **Approve check commands for this turn** and names the check command or
commands and any later reversible steps it covers, with no mention of edits. The first approval
covers the remaining reversible actions in that turn only; **Allow once** stays available for one
step.
Each covered or auto-allowed action writes a receipt line naming `batch_approval`, the tier
used, and the same reason; read-only allowlisted shell runs in that turn also use
`batch_approval`. A simple shell write inside the workspace by a safe producer command using `>`
or `>>` to plain relative paths (for example `printf hello > notes.txt`) is reversible only
when the turn undo snapshot can restore every target; the receipt names `reversible` and undo
restores it.

Read-only shell commands on the exact allowlist in `server/src/read-only.ts` (short listed forms
of `pwd`, `ls`, `stat`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `printf`, `echo`, `find`
without `-delete`/`-exec`, `git status`/`diff`/`log`/`show`/`branch --list`, `node --version`
and `npm ls`, plus chains of those with `&&`, `;`, `|`, grouped subshells and an in-workspace
`cd X && ...` step, with no redirection) run without a prompt and leave a receipt line naming
the rule, for example `read-only: git diff` or `read-only: cd + pwd + ls`. A chain made only of
those read-only steps and an allowlisted check (for example `pwd && git status && npm test`) is
a check: it asks nothing extra under the turn grant, is recorded as a check and never as an
edit, so it cannot trigger "No check ran after the last edit".

Classification labels a step for the receipt and undo; it does not decide whether a mode asks.
Anything the classifier cannot parse with certainty gets the stricter tier: deletes (including
`rm notes.txt`), writes outside the workspace (including `> ../outside.txt`), force-push, publish
or deploy, package installs, git history changes, external messages, credential access,
destructive migrations, read-only tools, any write the app cannot snapshot, and any shell command
not on the read-only allowlist and not a simple snapshotable inside-workspace write stay
`one-way`. That includes single and double quoting around expansion, `$(...)`, backticks, globs,
environment expansion or assignment, heredocs, a symlink created earlier in the same turn and then
written through, `cd` into a symlink, chained redirects and pipes, `tee`, `dd`, `find -delete`,
`xargs`, and `git` with external helpers. One-way steps ask in Ask and Auto with a plain one-line
reason on the card; Full access runs them without a card and records their tier and approval in
the receipt.

## Files and search

The workspace path opens a read-only file browser with text preview (512 KB cap, binary-safe)
and content search. **Search** in the run header finds text in the current run, or switch to
**All runs** to search every run's title, messages, tool output and proofs; results group by run
and open the selected one.

## Attachments

Up to 4 PNG/JPEG/WebP/GIF images (4 MB each) by paperclip, paste or drag and drop, sent to the
engine as ACP image blocks and replayed after reload.

## Restart and failure safety

A daemon restart closes any turn or permission left open as `connection_lost`, event numbering
continues, and unfinished tool steps become failed steps with a reason instead of a stuck
"Running" card. A slow approval check settles once even if the run is closed, cancelled,
disconnected or reconnected meanwhile, and it never writes after the approval is no longer
valid. On stop, the daemon waits for its `fx` child to exit and kills it after a bounded grace.
Losing the daemon connection shows a reconnecting banner and blocks the composer until it is
back. If a session log write fails, live events stay on screen with a warning notice and
`/api/health` plus `/api/state` report `logs.incomplete`; the next successful write clears the
flag and records a recovery notice that earlier events are missing after reload. Lesson
recording has a 15 s timeout with SIGKILL escalation and a 1 MB output cap.

## Long runs

Large session logs are compacted atomically when a turn ends. Replay loads the newest 300
compacted events first and **Load earlier history** fetches older pages; early slash commands
and latest usage, config and proof metadata travel with the page.

## Method and memory

Every run starts with the Fleet Method kernel as its system prompt, plus vault decisions, prose
lessons and the accepted lessons index from the configured vault path. New runs in a workspace
also receive a short bounded summary of the last three runs there (latest work turn's prompt,
proof verdict, changed files and checks) from saved run history, so a fresh session can answer
what changed last time without the user pasting old transcripts; the current session is never
included, secrets are redacted, and quoted prompts are marked as untrusted history.

When a run ends, Stolos captures evidence-linked lesson proposals automatically from real
session events: each carries a session id, turn id and the real proof or receipt when one
exists; candidates with no traceable moment are dropped. Review proposals in the **Lesson inbox**
from the sidebar or command palette: Accept adds one line to `lessons.index.md`, and Reject
requires a short reason. A lesson seen in two separate sessions becomes a proposed check or
policy rule; nothing installs itself. Existing `lessons.md` stays hand-editable and is never
rewritten. Typing `/` in the composer lists the engine's slash commands.
