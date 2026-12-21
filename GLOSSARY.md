# Glossary

- **Fleet IDE** — this app: local daemon on `127.0.0.1:4780`, browser/GTK window, and the agent
  runtime behind it.
- **Workspace / project** — a folder on disk Fleet has been pointed at. Stored as a project record
  with an id, path, name and added time.
- **Run / session** — one agent conversation inside a workspace. Has a title, project, status,
  turn count and update time. The sidebar lists sessions; the center shows the active one.
- **Turn** — one prompt plus the agent work it causes, ending with a receipt.
- **Engine** — the `fx acp` child process (Agent Client Protocol over stdio) that runs the model
  and tools. Fleet can attach, detach and resume a session.
- **Receipt** — the plain-text record of a turn: edits, checks, start/end times and stop reason in
  `fleet-gate-receipt v1` format. Each field is escaped to one safe token so a field value cannot
  add a line or another receipt field.
- **Gate** — the classifier that reads a receipt and returns a verdict. **Mirror** means the
  TypeScript implementation in `server/src/gate.ts`; **Rattle core** means the standalone binary
  at `core/build/fleet-gate`, built from `core/rattle/src/main.rt` and used first when present.
  **Bazel-proved Rattle core** is the current binary built via Rattle's Bazel proof rules
  (`npm run core:prove`), whose MIR proof verdict produced `fleet-gate.theorem`; the
  self-hosted compiler, AnTT checker and explicitly unproved stdlib modules stay trusted.
- **Rattle backend** — the target architecture in `docs/rattle-backend-plan.md` and ADR 0009:
  Rattle owns pure verified kernels, while the TypeScript loopback daemon stays the HTTP/SSE,
  ACP, process and persistence adapter. Today the gate and the `fleet-policy` v1/v2 permission
  and door-class kernel are written in Rattle. Rattle is a research preview, not production ready.
- **Policy kernel** — `fleet-policy` (`core/rattle/policy/policy.rt`), the Rattle binary behind
  permission option decisions and door classification. **Policy mirror** means `server/src/policy.ts`
  plus `server/src/door.ts`; results carry `source: "rattle"` only when the binary ran, otherwise
  `source: "ts"`.
- **Door class** — `reversible` actions (workspace edits, moves and deletes with a snapshot and
  known checks, plus simple shell redirect writes inside the workspace by a safe producer
  command when the turn undo baseline can snapshot every target) and `read-only` allowlisted
  probe runs (exact shell shapes in `server/src/read-only.ts`, mirrored in
  `core/rattle/policy/policy.rt`) can be auto-allowed and are covered by a turn's
  reversible-edits grant as `batch_approval`. The main approval button and Enter action on a
  reversible card grant that turn, and the card shows that it covers reversible edits, checks,
  and inside-workspace shell writes with an undo snapshot; `Allow once` remains as a
  one-step option. `one-way` actions (outside-workspace delete,
  force-push, publish/deploy, package installs, git history changes, external messages,
  credentials, destructive migrations, `rm`, unsafe shell operators or write/exec flags,
  arbitrary redirection, anything that cannot be snapshotted, `$(...)`, `xargs`, `sudo`, `env`
  prefixes, `bash -c`, `git` write subcommands, `find -delete`/`-exec`, read-only tools, and any
  unknown shell command or tool or flag) always ask one by one. A grant lasts only for the
  current turn. The prompt and receipt use the same plain tier words (`Reversible` /
  `One-way` on the card, `reversible` / `one-way` in the receipt) and the same reason text.
- **Solo run** — all runs are solo runs: Stolos runs one agent per run and does not create subagents.
- **ACP support** — Stolos implements three inbound ACP methods: `session/request_permission`, `fs/read_text_file` and `fs/write_text_file`. Other inbound requests get a method-not-implemented error. Unknown `session/update` variants show one visible notice per variant in a run episode, naming the variant, instead of being dropped silently.
- **Check** — an execute tool running a known verification command (test, build, lint,
  typecheck or assertion tool). Read-only inspection (`cat`, `ls`, `grep`, `git status`,
  `git diff`), navigation, arbitrary scripts, inline interpreter bodies and file-mutating
  commands are not checks; allowlisted read-only probes still appear as `read_only` lines in
  the receipt, a shell command that writes files is recorded as a `shell` edit (a reversible
  shell write with no later check ends the neutral `NEEDS_CHECK` state, never one-way),
  and pipeline/`||` writes are scanned but never count as checks.
- **Done contract** — optional record on a turn with one to three observable criteria, each with
  an exact check command or workspace-relative artifact, the user's request in their own words,
  a baseline captured before the first edit and post-last-edit evidence. Pure questions and tiny
  edits have no contract. A valid contract that arrives after the first edit is kept as a late
  contract (`contract_late yes`): Stolos runs its check commands against the final edit instead
  of dropping the turn to `NEEDS_CHECK`.
- **Verdicts** — without a contract: `VERIFIED` (a check passed after the last edit),
  `NEEDS_CHECK` (edits after the last passing check or no check, with Run check available when a
  check applies), `FAILED` (last check failed), `DONE` (successful one-way approved actions or
  successful mixed edits with a one-way approval when no check applies and no check failed;
  every one-way approval is named in the receipt), `NOT VERIFIED` (a shell command failed, or
  the contract criteria failed), `CHECK_PASSED` (no edits, last check passed), `CHECK_FAILED`
  (no edits, last check failed), `NO_CHANGES` (no edits and no check; a write that leaves a file
  byte-identical is not an edit). With a contract: `VERIFIED` (every criterion has a valid
  pre-edit baseline unless the contract is late, and passed after the last edit), `NOT VERIFIED`
  (a mapped criterion failed or no edit happened), `INCONCLUSIVE` (missing baseline, command
  could not run, or criterion not mapped to post-edit evidence). An invalid contract is logged
  in the receipt as `contract_invalid` for debugging but falls back to the neutral unchecked
  note (with Run check), never showing the raw parse error in the user's proof.
- **Turn proof** — the inline proof card a finished turn leaves in the transcript; opens the full
  receipt sheet (checks, edits, raw receipt). The header and right rail track the latest verdict.
- **Files sheet** — the read-only workspace browser opened from the run header: folders, file
  sizes and a 512 KB text preview, confined to the project folder.
- **Changes sheet** — the run's changed files and diff previews opened from the header's
  Changes trigger, grouping completed tool diffs with the paths recorded in turn receipts
  (including shell writes).
- **Slash commands** — engine-advertised commands shown when the composer draft starts with `/`
  (`/compact`, `/rename`, plus anything else fx advertises).
- **Fleet Method** — the always-on system prompt kernel (12 rules) and seven steps shown in the
  right rail: Orient, Sharpen, Design, Build, Prove, Review, Compound.
- **Skills** — shared skills from `~/.agents/skills`, listed in the right rail and insertable into
  a prompt as `$name`.
- **Night Press / Day Press** — the dark and light themes defined in [ADR 0011](docs/adr/0011-unslop-quiet-workbench.md).
  Night Press uses a neutral graphite ramp (`#111214` canvas) and Day Press uses neutral paper
  (`#f6f6f4` canvas), both with monochrome ink primary buttons and one restrained teal accent
  (`#3bc4ad` dark / `#0d7468` light).
- **Kairos (superseded)** — the previous visual direction (ADR 0010: near-black grid canvas,
  uppercase mono labels, neon signals, glow dots and curved arcs), superseded by ADR 0011.
- **Attachment** — a PNG/JPEG/WebP/GIF image (≤4 MB, up to 4) attached to a prompt through
  the composer paperclip or paste; sent as an ACP image block, shown in the user message and
  replayed from `user.message`.
- **Run search** — the header's Search sheet over the current run's messages, plans, notices,
  tool output and proofs. **All runs** searches every run's title and stored events with
  bounded budgets and reports truncation honestly.
- **Paged replay** — long runs load the newest 300 compacted events first; **Load earlier
  history** fetches older pages (`GET /api/sessions/:id/events?before=`). Earlier commands and
  latest usage, config and proof metadata travel with the page, and live events stay in a
  per-run tail so a page rebuild never drops them. Proof and receipt evidence links resolve their
  event ID in the current run's loaded events, read-only, paging earlier events when needed.
- **Files search** — the Files sheet's workspace content search (`GET /api/projects/:id/search`):
  bounded (80 matches / 1500 files / 20,000 entries), skipping hidden/secret/binary/large files
  and common build folders including their symlinked targets; truncated only when something was
  left out.
- **Snapshot / Restore** — the previous raw bytes (base64, ≤2 MB) saved from the file as it is
  read at execution or approval time for an approval-gated write, or immediately before a client
  fs write (`~/.local/share/fleet-ide/snapshots/<session>/`), listed in Changes and restorable
  with a confirmation. A denied, failed-before-write or no-op edit keeps no snapshot; previews
  never save one. Restore refuses secret paths, folders and paths with symlink components;
  restoring a created file deletes it. Per-file snapshots cover edit tools and file API writes.
- **Turn undo** — each turn that changes workspace files shows **Undo this turn** with the file
  count. Stolos captures the workspace state at turn start (non-secret regular files up to 2 MB),
  finds every workspace file the turn changed (including files written or deleted by approved
  shell commands), and restores them all in one action. A file deleted outside the workspace,
  changed outside the app, now a symlink/folder, secret, or too large/inconsistent is named as
  not restored; a partial undo says "Partially undone" and never reads as fully undone. The
  result updates the turn receipt (`undo status` / `undo restored` / `undo not_restored` lines),
  the proof card, and the Changes list, and persists with the run across a reload. Turns with no
  file changes show no undo control.
- **Lesson inbox** — the review dialog for evidence-linked lesson proposals captured automatically
  when a run ends. Proposed lessons stay proposed until one-click Accept or Reject with a short
  reason. Accept writes one line to `lessons.index.md`; full bodies load on demand from the inbox.
  A lesson seen in two separate sessions becomes a proposed check or policy rule, and nothing
  installs itself. Existing `lessons.md` prose stays readable and editable by hand.
- **Structured lessons** — `lessons.json` holds records with `id`, `evidence` (session id, turn
  id, and real proof/receipt/file line when present), `kind` (`mechanical`, `judgement` or
  `navigation`), `scope`, `status` (`proposed`, `accepted` or `rejected`) and `seen_in`. Bad or
  missing evidence drops the candidate. `lessons.index.md` is the small injected index: one line
  per accepted lesson, at most 50 lines, 160 characters per line and about 2,000 tokens.
- **Evidence IDs** — additive `evidenceEventIds` on new receipts, proofs and contract verdicts,
  plus per-item event seqs for edits, approvals, checks, baselines and results. The receipt's
  `evidence_ledger v1` lines let the gate verify each referenced event resolves in the same
  session and turn and that every edit, check and timestamped contract result is bound to an
  in-range reference; old records without the field stay valid and show no replay links. The
  replay view opens the exact event read-only without adding log writes.
- **Log compaction** — merging consecutive streamed deltas and repeated tool updates in a
  session log over 256 KB when a turn ends, and compacting replay, while keeping seq and final
  transcript state.
- **Scrim** — the flat overlay behind dialogs and sheets (`--scrim` / `bg-scrim` in
  `tokens.css`); no blur or hardcoded overlay colours.
- **Finish notice** — the toast shown when a run that is not on screen emits its gate proof; it
  names the verdict and offers **Open run**. Active-run proofs do not toast.
- **FocusSheet** — the house sheet shell (Morphing Dialog at ≥768px, Vaul drawer below 768px) used
  for the proof, turn-proof, files and mobile sessions sheets; the other dialogs (settings,
  workspaces, new run, run manage, lesson inbox, command palette) use the COSS Dialog.
