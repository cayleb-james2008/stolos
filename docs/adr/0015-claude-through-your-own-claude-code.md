# ADR 0015: Claude models through your own Claude Code

- Date: 2026-12-22
- Status: Accepted

## Context

The owner wants his Claude models in Stolos, on his subscription and not on an API key. Three ways were looked at:

- **Through `fx`.** It cannot use a Claude plan; Claude models there are paid by use.
- **With the Agent SDK or an ACP adapter for it.** That brings a second copy of Claude Code, about 200 MB, and a layer
  that hides what it does with permissions and messages.
- **Start the Claude Code that is installed and signed in**, and speak its own JSON over standard input and output.

## Decision

- **His own Claude Code, unmodified.** `claude -p` with JSON both ways is one more engine beside `fx`. Stolos has no
  copy of it, offers no sign-in and never reads one.
- **It speaks in the names Stolos knows.** `server/src/claude/` turns its messages into the updates `fx` sends, so
  cards, evidence, helpers and history exist once.
- **It runs in the same box, and each of its commands in one more.** Claude Code has to renew its sign-in in the real
  `~/.claude`, so it sees that one part of it. A command sees an empty folder instead, and none of Claude's settings.
- **A config folder for each run.** His sessions stay his, and nothing he or a project set up for Claude Code (hooks,
  plugins, permissions, MCP servers) takes part. What a run may do is decided in Stolos alone.
- **A change of engine starts afresh with a handover.** Neither can open what the other has saved, so the new one is
  told what was said and done, from Stolos' own log.

## Consequences

- Claude Code changes often. The real one is not part of the tests; a stand-in speaks what version 2.1 speaks. A
  message Stolos does not know is passed over.
- It takes about 160 MB for a small job, some 50 MB of that its own when other Claude programs run. `fx` takes 15 MB
  and stays the engine for everything else. Practice never runs on a Claude plan.
- The rule that keeps Claude's own file tools out of the sign-in is Claude Code's. SECURITY.md says where it ends.
