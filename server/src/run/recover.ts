import fs from "node:fs";
import path from "node:path";
import type { FleetEvent, ToolState } from "../types.ts";
import type { Store } from "../store.ts";
import type { Events } from "./events.ts";
import type { Snapshots } from "../snapshots.ts";
import { cutOff } from "./heard.ts";
import { changedTurns, openTurn } from "./history.ts";
import { sweep } from "../attic.ts";
import { sweepFolders } from "../claude/folder.ts";

const RESTARTED = "Stolos restarted before this finished.";
const KEPT_TURNS = 200;

/** A restart loses every live turn, card and helper: say so in the log, honestly. */
function closeOpen(store: Store, events: Events, sessionId: string, log: FleetEvent[]): void {
  const turn = openTurn(log);
  const asks = new Set<string>();
  const latest = new Map<string, FleetEvent>();
  for (const ev of log) {
    const d = ev.data || {};
    if (ev.type === "ask") asks.add(String(d.id));
    else if (ev.type === "ask.done") asks.delete(String(d.id));
    else if (ev.type === "helper" || ev.type === "check") latest.set(ev.type + String(d.id), ev);
    else if (ev.type === "tool.call" || ev.type === "tool.update") {
      const tool = d.tool as ToolState | undefined;
      if (tool?.toolCallId) latest.set("tool" + tool.toolCallId, ev);
    }
  }
  const emit = (type: string, data: Record<string, unknown>) => events.emit(sessionId, type, data);
  for (const id of asks) emit("ask.done", { id, choice: null, by: "stolos" });
  for (const ev of latest.values()) {
    const d = ev.data;
    const tool = d.tool as ToolState | undefined;
    if (tool && tool.status !== "completed" && tool.status !== "failed") {
      emit("tool.update", { tool: { ...tool, status: "failed", content: [{ type: "content", content: { type: "text", text: RESTARTED } }] } });
    } else if (ev.type === "helper" && d.state === "working") emit("helper", { ...d, state: "stopped", endedAt: Date.now(), doing: undefined });
    else if (ev.type === "check" && d.state === "running") emit("check", { ...d, state: "failed", line: RESTARTED });
  }
  if (turn) {
    emit("result", { turnId: turn, word: "STOPPED", line: RESTARTED, reason: RESTARTED + " Anything it had already changed is still in your files. Your next message carries on from there.", source: "ts", seconds: 0, undo: { ready: false } });
    emit("turn.ended", { turnId: turn, stopReason: "connection_lost", usage: null, recovered: true, unheard: cutOff(log) });
    store.updateSession(sessionId, { lastStopReason: "connection_lost" });
  }
}

/** `pinned`: snapshots of a project that must be kept whatever their age. */
export function recover(store: Store, events: Events, snapshots: Snapshots, pinned: (projectId: string) => string[]): void {
  // Nothing of the previous process is alive, so its temporary folders are stale.
  for (const name of ["tmp", "c", "runs"]) fs.rmSync(path.join(store.dir, name), { recursive: true, force: true });
  const kept = new Map<string, { at: number; from: string; to: string }[]>();
  const copied = new Set<string>();
  for (const session of store.listSessions()) {
    const log = store.readEvents(session.id, 0);
    closeOpen(store, events, session.id, log);
    if (session.status === "running" || session.status === "attention") {
      const updated = store.updateSession(session.id, { status: "idle", updatedAt: Date.now() });
      if (updated) events.emit(session.id, "session.updated", { session: updated });
    }
    const list = kept.get(session.projectId) ?? [];
    for (const t of changedTurns(log)) {
      list.push({ at: session.updatedAt, from: t.from, to: t.to });
      if (t.files?.some((f) => f.kept)) copied.add(t.turnId);
    }
    kept.set(session.projectId, list);
  }
  sweep(store.dir, copied);
  sweepFolders(store.dir, (runId) => Boolean(store.getSession(runId)));
  // Undo keeps the last 200 turns of each project; older snapshots are dropped.
  for (const [projectId, turns] of kept) {
    const project = store.getProject(projectId);
    if (!project || turns.length <= KEPT_TURNS || !fs.existsSync(project.path)) continue;
    const trees = turns.sort((a, b) => b.at - a.at).slice(0, KEPT_TURNS).flatMap((t) => [t.from, t.to]).concat(pinned(projectId));
    void snapshots.keep(project.path, trees).catch(() => {});
  }
}
