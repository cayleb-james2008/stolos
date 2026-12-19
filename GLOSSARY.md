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
  `fleet-gate-receipt v1` format.
- **Gate** — the classifier that reads a receipt and returns a verdict. **Mirror** means the
  TypeScript implementation in `server/src/gate.ts`; **Rattle core** means the standalone binary
  at `core/build/fleet-gate`, built from `core/rattle/src/main.rt` by the bundled Rattle
  compiler and used first when present.
- **Check** — an execute tool running a verification command (test, build, lint, typecheck,
  script or assertion). Read-only inspection (`cat`, `ls`, `grep`, `git status`, `git diff`),
  navigation and file-mutating commands are not checks; a shell command that writes files is
  recorded as a `shell` edit.
- **Verdicts** — `VERIFIED` (a check passed after the last edit), `NEEDS_CHECK` (edits after the
  last passing check or no check), `FAILED` (last check failed), `NO_CHANGES` (no edits; a
  write that leaves a file byte-identical is not an edit).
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
- **Delegate** — a subagent/tool step visible in the transcript and counted in the right rail.
- **Night Press / Day Press** — the dark and light themes (graphite + ember; warm paper + ember).
- **FocusSheet** — the house sheet shell (Morphing Dialog on desktop, Vaul drawer on phones) used
  for the proof, turn-proof, files and mobile sessions sheets; the other dialogs (settings,
  workspaces, new run, run manage, retro, command palette) use the COSS Dialog.
