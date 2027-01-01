# ADR 0016: Connected tools (his browser, Blender and Fleet)

- Date: 2026-12-22
- Status: Accepted

## Context

In OpenCode the agent opens pages in the owner's browser, builds in Blender and asks Fleet (Fleet
stopped being a tool server on Dec 31; what it says now comes with each message). Stolos
runs the agent in a sealed box, and those jobs need programs and state on his computer, outside the
box. He said yes to connected tools on Dec 22.

## Decision

- **One list, read from OpenCode.** `server/src/tool-servers/found.ts` reads the MCP servers he set
  up in `~/.config/opencode` each time. There is no second list in Stolos. Servers a project brings
  along (`.mcp.json`) stay out: they are programs of strangers and need his yes.
- **Outside the box, with his rights.** `tool-servers/line.ts` starts a server as a program or opens
  its address. It runs with his rights, not in the box. A server that keeps a key in a file is not
  read; `{env:NAME}` is taken from where Stolos runs.
- **His yes comes first.** `run/server-tools.ts` asks once per run, at the first use, with **Yes,
  in this run**, **Always** or **No**. **Always** is kept in the app's settings
  (`tool-servers.json`, and `POST /api/tools/NAME` with `{"use":"always"}`); Settings lists each
  server with its number of tools, or why it does not answer, and Ask, Always or Off. In Ask-first
  mode each use asks as a card. Practice runs never get them.
- **The engine sees only names at first.** `fx` gets one MCP address per server through the door,
  `/NAME`, with `alwaysLoaded: false`, so it loads the names and fetches a tool's details on use.
  Claude gets the same addresses in `--mcp-config` with `ToolSearch`; its own `stolos` tools stay
  always loaded. The agent is told which servers exist, that they work on his computer and not in
  the box, and that he is asked at first use.
- **Pictures come back to him.** An answer that carries an image is kept (`run/pictures.ts`) and
  shown small in the work line; a click makes it big. Pictures go when the run is removed.

## Consequences

- What a tool does is not checked by Stolos: it acts on his computer with his rights, and a server
  is a program he installed. SECURITY.md says so.
- Limits on the servers he chose: in his browser only pages the agent opened itself (his tabs are
  his); never start a second browser server; Blender files are looked at, not saved over.
- A server that is slow or silent is left out of the run; the next use tries again. A line is
  closed after ten minutes of quiet, and a forgotten session is opened once more.
