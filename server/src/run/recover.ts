import fs from "node:fs";
import path from "node:path";
import type { FleetEvent, ToolState } from "../types.ts";
import type { Store } from "../store.ts";
import type { Events } from "./events.ts";
import type { FileChange, Snapshots } from "../snapshots.ts";
import { AFTER_STOP, canUndo } from "./changes.ts";
import { cutOff } from "./heard.ts";
import { changedTurns, openTurn, turnStart } from "./history.ts";
import { reopenHold, sweep } from "../attic.ts";
import { lastBeat } from "./alive.ts";
import { sweepFolders } from "../claude/folder.ts";
import { STANDS } from "../../../opencode/gui/words.ts";

const RESTARTED = "Stolos restarted before this finished.";
/** The one line the chat shows when a killed turn goes on by itself. */
export const RESTART_LINE = "Stolos restarted. Going on where it stopped.";
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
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

/** A turn that was under way when the process died. */
type Open = {
  session: { id: string; projectId: string; updatedAt: number; practice?: unknown; hidden?: true };
  turnId: string;
  start: string | null;
  unheard: string[];
  alive: number;
  startedAt: number;
  message: string;
  stopped: boolean;
  resumed: boolean;
};
type Found = { from: string; to: string; files: FileChange[] };

/** A killed turn that goes on by itself in the same turn. */
export type ResumeTurn = {
  sessionId: string;
  turnId: string;
  startedAt: number;
  message: string;
  start: string;
  unheard: string[];
  later: string[];
  found: Found;
};

/** A file changed later than the last sign of life is his: Undo must leave it. A file that is gone counts as the agent's. */
function markLater(root: string, alive: number, file: FileChange): FileChange {
  if (file.status === "deleted") return file;
  try {
    const stat = fs.lstatSync(path.join(root, file.path));
    if (stat.isFile() && stat.mtimeMs > alive) return { ...file, kept: false, later: true, note: AFTER_STOP };
  } catch {
    // gone: putting it back loses nothing
  }
  return file;
}

/** What it had changed until then; null when the files cannot be compared. `settle` also settles the held losses (and
 *  prunes the copies kept for the turn, so a resumed turn leaves it false until its end). */
async function changedBy({ session, turnId, start, alive }: Open, store: Store, snapshots: Snapshots, settleHold: boolean): Promise<Found | null> {
  const project = store.getProject(session.projectId);
  if (!start || !project || !fs.existsSync(project.path)) return null;
  try {
    const { tree } = await snapshots.take(project.path);
    let files = tree !== start ? await snapshots.changes(project.path, start, tree).catch(() => []) : [];
    if (settleHold) {
      const hold = reopenHold(store.dir, project.path, turnId);
      if (hold) files = await hold.settle(files, start);
    }
    return { from: start, to: tree, files: files.map((file) => markLater(project.path, alive, file)) };
  } catch {
    return null;
  }
}

/** For a turn that ends now: add what it lost to the snapshots' changes, still marking his later edits. */
async function withHold(open: Open, base: Found, store: Store): Promise<Found> {
  const project = store.getProject(open.session.projectId);
  if (!project) return base;
  const hold = reopenHold(store.dir, project.path, open.turnId);
  if (!hold) return base;
  const files = (await hold.settle(base.files, base.from)).map((file) => markLater(project.path, open.alive, file));
  return { ...base, files };
}

/** It always ends, and says what it left behind. */
function endTurn({ session, turnId, unheard }: Open, found: Found | null, events: Events): void {
  const files = found?.files ?? [];
  if (found && (found.from !== found.to || files.length)) events.emit(session.id, "changes", { turnId, ...found });
  const undo = canUndo(files, false);
  const left = undo ? "Undo takes back what it had changed." : "Anything it had already changed is still in your files.";
  events.emit(session.id, "result", { turnId, word: "STOPPED", line: RESTARTED, reason: RESTARTED + " " + left + " Your next message carries on from there.", source: "ts", seconds: 0, undo: { ready: undo } });
  events.emit(session.id, "turn.ended", { turnId, stopReason: "connection_lost", usage: null, recovered: true, unheard });
}

/** `pinned`: snapshots of a project that must be kept whatever their age. Returns the turns that go on by themselves. */
export async function recover(store: Store, events: Events, snapshots: Snapshots, pinned: (projectId: string) => string[]): Promise<ResumeTurn[]> {
  // Nothing of the previous process is alive, so its temporary folders are stale.
  for (const name of ["tmp", "c", "runs"]) fs.rmSync(path.join(store.dir, name), { recursive: true, force: true });
  const kept = new Map<string, { at: number; from: string; to: string }[]>();
  const copied = new Set<string>();
  const opens: Open[] = [];
  const beat = lastBeat(store.dir) ?? 0;
  for (const session of store.listSessions(undefined, true)) {
    const log = store.readEvents(session.id, 0);
    const turn = closeCards(events, session.id, log);
    const list = kept.get(session.projectId) ?? [];
    for (const t of changedTurns(log)) {
      list.push({ at: session.updatedAt, from: t.from, to: t.to });
      if (t.files?.some((f) => f.kept)) copied.add(t.turnId);
    }
    kept.set(session.projectId, list);
    if (turn) {
      const started = log.findLast((e) => e.type === "turn.started" && e.data.turnId === turn);
      const said = log.findLast((e) => e.type === "user.message");
      opens.push({
        session, turnId: turn, start: turnStart(log, turn), unheard: cutOff(log), alive: Math.max(beat, log.at(-1)?.at ?? 0),
        startedAt: started?.at ?? Date.now(), message: String(said?.data.text ?? ""),
        stopped: log.some((e) => e.type === "turn.cancelled" && e.data.turnId === turn),
        resumed: log.some((e) => e.type === "turn.resumed" && e.data.turnId === turn),
      });
    } else if (session.status === "running" || session.status === "attention") {
      const updated = store.updateSession(session.id, { status: "idle", updatedAt: Date.now() });
      if (updated) events.emit(session.id, "session.updated", { session: updated });
    }
  }
  const resumes: ResumeTurn[] = [];
  for (const open of opens) {
    const base = await changedBy(open, store, snapshots, false);
    const fresh = Date.now() - open.alive <= MAX_AGE_MS;
    const canResume = Boolean(base) && !open.session.practice && !open.session.hidden && !open.stopped && !open.resumed && fresh;
    if (canResume && base) {
      // Once per turn: a second death finds this mark and ends like before.
      events.emit(open.session.id, "turn.resumed", { turnId: open.turnId });
      events.emit(open.session.id, "notice", { text: RESTART_LINE, tone: "info" });
      kept.get(open.session.projectId)!.push({ at: open.session.updatedAt, from: base.from, to: base.to });
      copied.add(open.turnId);
      resumes.push({
        sessionId: open.session.id, turnId: open.turnId, startedAt: open.startedAt, message: open.message,
        start: base.from, unheard: open.unheard, later: base.files.filter((f) => f.later).map((f) => f.path), found: base,
      });
      continue;
    }
    const found = base ? await withHold(open, base, store) : null;
    endTurn(open, found, events);
    if (found) {
      kept.get(open.session.projectId)!.push({ at: open.session.updatedAt, from: found.from, to: found.to });
      if (found.files.some((f) => f.kept)) copied.add(open.turnId);
    }
    const updated = store.updateSession(open.session.id, { status: "idle", updatedAt: Date.now(), lastStopReason: "connection_lost", unseen: true, left: STANDS.stopped });
    if (updated) events.emit(open.session.id, "session.updated", { session: updated });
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
  return resumes;
}
