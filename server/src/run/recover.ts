import fs from "node:fs";
import path from "node:path";
import type { FleetEvent, ToolState } from "../types.ts";
import type { Store } from "../store.ts";
import type { Events } from "./events.ts";
import type { Snapshots, FileChange } from "../snapshots.ts";
import { changedTurns, openTurn, turnStart } from "./history.ts";
import { reopenHold, sweep } from "../attic.ts";

const RESTARTED = "Stolos restarted before this finished.";
const KEPT_TURNS = 200;

/** A restart loses every live turn, card and helper: close the cards and helpers it left open. */
function closeCards(events: Events, sessionId: string, log: FleetEvent[]): string | null {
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
  return turn;
}

function finishTurn(events: Events, sessionId: string, turnId: string, files: FileChange[]): void {
  const n = files.length;
  const tail = n
    ? ` ${n} ${n === 1 ? "file" : "files"} changed since it began; Undo puts ${n === 1 ? "it" : "them"} back.`
    : " Anything it had already changed is still in your files.";
  const line = RESTARTED + tail;
  const reason = line + " Send your message again to carry on.";
  events.emit(sessionId, "result", { turnId, word: "STOPPED", line, reason, source: "ts", seconds: 0, undo: { ready: n > 0 } });
  events.emit(sessionId, "turn.ended", { turnId, stopReason: "connection_lost", usage: null, recovered: true });
}

type Open = { session: { id: string; projectId: string; updatedAt: number }; turnId: string; start: string | null };

/** Undo what an open turn had changed before the process died. */
async function recoverOpen(store: Store, events: Events, snapshots: Snapshots, open: Open): Promise<{ projectId: string; from: string; to: string; files: FileChange[] } | null> {
  const { session, turnId, start } = open;
  const project = store.getProject(session.projectId);
  if (!start || !project || !fs.existsSync(project.path)) return null;
  try {
    const end = (await snapshots.take(project.path)).tree;
    let files = end !== start ? await snapshots.changes(project.path, start, end).catch(() => []) : [];
    const hold = reopenHold(store.dir, project.path, turnId);
    if (hold) files = await hold.settle(files, start);
    if (end !== start || files.length) events.emit(session.id, "changes", { turnId, from: start, to: end, files });
    finishTurn(events, session.id, turnId, files);
    return { projectId: session.projectId, from: start, to: end, files };
  } catch {
    // The files cannot be read now: the turn still ends honestly, without Undo.
    finishTurn(events, session.id, turnId, []);
    return null;
  }
}

/** `pinned`: snapshots of a project that must be kept whatever their age. */
export async function recover(store: Store, events: Events, snapshots: Snapshots, pinned: (projectId: string) => string[]): Promise<void> {
  // Nothing of the previous process is alive, so its temporary folders are stale.
  for (const name of ["tmp", "c", "runs"]) fs.rmSync(path.join(store.dir, name), { recursive: true, force: true });
  const kept = new Map<string, { at: number; from: string; to: string }[]>();
  const copied = new Set<string>();
  const opens: Open[] = [];
  for (const session of store.listSessions()) {
    const log = store.readEvents(session.id, 0);
    const turn = closeCards(events, session.id, log);
    const list = kept.get(session.projectId) ?? [];
    for (const t of changedTurns(log)) {
      list.push({ at: session.updatedAt, from: t.from, to: t.to });
      if (t.files?.some((f) => f.kept)) copied.add(t.turnId);
    }
    kept.set(session.projectId, list);
    if (turn) opens.push({ session, turnId: turn, start: turnStart(log, turn) });
    else if (session.status === "running" || session.status === "attention") {
      const updated = store.updateSession(session.id, { status: "idle", updatedAt: Date.now() });
      if (updated) events.emit(session.id, "session.updated", { session: updated });
    }
  }
  for (const open of opens) {
    const recovered = await recoverOpen(store, events, snapshots, open);
    if (recovered) {
      const list = kept.get(recovered.projectId) ?? [];
      list.push({ at: open.session.updatedAt, from: recovered.from, to: recovered.to });
      kept.set(recovered.projectId, list);
      if (recovered.files.some((f) => f.kept)) copied.add(open.turnId);
    }
    const updated = store.updateSession(open.session.id, { status: "idle", updatedAt: Date.now(), lastStopReason: "connection_lost" });
    if (updated) events.emit(open.session.id, "session.updated", { session: updated });
  }
  sweep(store.dir, copied);
  // Undo keeps the last 200 turns of each project; older snapshots are dropped.
  for (const [projectId, turns] of kept) {
    const project = store.getProject(projectId);
    if (!project || turns.length <= KEPT_TURNS || !fs.existsSync(project.path)) continue;
    const trees = turns.sort((a, b) => b.at - a.at).slice(0, KEPT_TURNS).flatMap((t) => [t.from, t.to]).concat(pinned(projectId));
    void snapshots.keep(project.path, trees).catch(() => {});
  }
}
