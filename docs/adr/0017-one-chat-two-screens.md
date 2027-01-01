# ADR 0017: One chat, two screens (Stolos and OpenCode)

- Date: 2027-01-01
- Status: Accepted

## Context

The owner works in OpenCode's desktop app and in Stolos. Asked whether Stolos should be an app of its own or a part inside
OpenCode, he chose both, "synced as well". Two stores that are kept equal go apart sooner or later: a line that
breaks, two writers, a restart in the middle of an answer.

## Decision

- **One store, and it is OpenCode's.** A chat lives in the OpenCode that runs on this computer. Stolos lists it, shows it and
  passes on what he says and picks. Nothing is copied, so there is nothing to bring into line again.
- **Through OpenCode's own server.** `server/src/opencode/` uses its HTTP API and its event stream, with the address and
  password from the file OpenCode registers itself in. Stolos never opens OpenCode's database and never starts a second
  server beside a running one: starting is left to OpenCode's own command, which looks for a running one first.
- **New runs begin there.** Unless the model he picked last is another service's, a new run is an OpenCode chat from its first words.
  One on `fx`, Claude Code or another engine stays in Stolos; OpenCode's start screen lists it and a click opens it in Stolos.
- **OpenCode does the work, by its own rules.** Its permissions count, also when he types in Stolos. There is no box,
  no snapshot, no Undo and no result line in such a chat, and the screen does not offer them. “Ask first” is the one thing
  Stolos adds there: two rules of that chat, in front of anything he forbade, and never one that allows more.
- **A panel in OpenCode, as a plugin.** `opencode/` shows there what Stolos shows here: what he asked for, who works on
  it, the last check. It reads, and writes one thing: that he has seen a chat he opened.

## Consequences

- With OpenCode closed the list stays as it was last seen. An open Stolos screen, opening a chat or sending starts OpenCode's
  server, without its window.
- After a broken line, a restart or a step back in OpenCode, the chat is read again as a whole rather than patched up.
- Stolos depends on OpenCode's API. The tests run against a stand-in made from the real answers
  (`server/test/opencode-kit.ts`); a new OpenCode has to be tried against it.
- A trial Stolos (one with `FLEET_IDE_DATA`) leaves his chats alone unless it is told which OpenCode to use.