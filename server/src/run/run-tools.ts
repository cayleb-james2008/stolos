// What a run is wired to: Stolos' own tools at its door, those of his tool servers, and the watch on its helpers.
import { openPort } from "../box-port.ts";
import { spokenId } from "../claude/account.ts";
import { hostOf, searchForRun } from "../picker-search.ts";
import type { SessionRec } from "../types.ts";
import type { Agent } from "./agent.ts";
import { agentTools } from "./agent-tools.ts";
import type { Asks } from "./asks.ts";
import { Helpers } from "./helpers.ts";
import { controlOf } from "./launch.ts";
import { modeOf } from "./mode.ts";
import type { Outside } from "./outside.ts";
import type { TurnGrant } from "./permission.ts";
import { announcePictures } from "./pictures.ts";
import { ServerTools } from "./server-tools.ts";
import type { Shared } from "./shared.ts";
import type { Turn } from "./turn.ts";

type Run = {
  shared: Shared;
  id: string;
  emit: (type: string, data: Record<string, unknown>) => void;
  asks: Asks;
  rec: () => SessionRec;
  agent: () => Agent;
  outside: () => Outside;
  /** The turn that is running; null once he stopped it. */
  turn: () => Turn | null;
  turnId: () => string;
  grant: () => TurnGrant;
};

export function runTools({ shared, id, emit, asks, rec, agent, outside, turn, turnId, grant }: Run) {
  const alone = () => Boolean(shared.store.getSession(id)?.practice);
  const serverTools = new ServerTools({
    servers: shared.servers,
    asks,
    turn,
    mode: () => modeOf(rec()),
    grant,
    alone,
    outside: (port) => openPort(controlOf(shared, id), port),
    keep: (server, tool, answer) => announcePictures(emit, shared.store.dir, id, server, tool, answer),
  });
  const tools = {
    ...agentTools({
      emit,
      asks,
      turn,
      outside,
      note: () => agent().note,
      project: () => agent().project().path,
      alone,
      ...(alone() ? {} : { search: (query: string) => searchForRun(query, hostOf(shared, rec().projectId, agent().project().path, id, turnId())) }),
    }),
    server: (name: string) => serverTools.served(name),
  };
  return { serverTools, tools };
}

/** The run's helpers, each named by a model only once the engine has said which. */
export function runHelpers(shared: Shared, emit: Run["emit"], rec: () => SessionRec, engineSession: () => string | undefined): Helpers {
  return new Helpers({
    emit: (helper) => emit("helper", helper),
    fxHome: shared.fxHome,
    sessionId: () => engineSession() || rec().fxSessionId || "",
    watching: shared.watching,
    nameOf: (id) => shared.connections?.nameOf?.(rec().connection ?? "chatgpt", id) ?? spokenId(id) ?? id,
  });
}
