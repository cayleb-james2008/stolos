import type { FileChange, Snapshots } from "../snapshots.ts";
import type { Events } from "./events.ts";
import { changedTurns, lastResult } from "./history.ts";
import { bringBack } from "../attic-restore.ts";

export type Trees = { events: Events; snapshots: Snapshots; sessionId: string; project: string };

const notFound = (message: string) => Object.assign(new Error(message), { status: 404 });
export const AFTER_STOP = "Changed after Stolos had stopped";

/** A file he changed while Stolos was down is his: Undo leaves it. */
export const keptLater = (files: FileChange[], paths: string[]): FileChange[] => {
  const set = new Set(paths);
  return files.map((f) => (set.has(f.path) && f.status !== "deleted" ? { ...f, kept: false, later: true, note: AFTER_STOP } : f));
};

/** The trees around one turn, or around all of the run's changes, and the files lost that neither tree holds. */
function span(at: Trees, turn: string): { from: string; to: string; lost: Map<string, FileChange> } | null {
  const turns = changedTurns(at.events.eventsFor(at.sessionId));
  const found = turn === "all" ? turns : turns.filter((t) => t.turnId === turn);
  if (!found.length) return null;
  const lost = new Map(found.flatMap((t) => t.files.filter((f) => f.note).map((f) => [f.path, f] as const)));
  return { from: found[0].from, to: found[found.length - 1].to, lost };
}

export async function changes(at: Trees, turn: string) {
  const trees = span(at, turn);
  if (!trees) return { files: [] };
  const files = await at.snapshots.changes(at.project, trees.from, trees.to);
  return { files: [...files.filter((f) => !trees.lost.has(f.path)), ...trees.lost.values()] };
}

export async function diff(at: Trees, turn: string, file: string) {
  const trees = span(at, turn);
  if (!trees || !file) throw notFound("No changes to show");
  const note = trees.lost.get(file)?.note;
  if (note) return { path: file, additions: 0, deletions: 0, lines: [{ t: "hunk" as const, text: note }], truncated: false, changed: true };
  return at.snapshots.diff(at.project, trees.from, trees.to, file);
}

/** Whether Undo could do anything. Beside another run only a lost file comes back: the rest may be the other one's work. */
export const canUndo = (files: FileChange[], shared: boolean): boolean => files.some((f) => f.kept || (!shared && !f.note));

/** Put back what a turn changed. Files he changed since are kept and named. */
export async function undo(at: Trees, turnId: string, file?: string) {
  const trees = turnId === "all" ? null : span(at, turnId);
  const result = lastResult(at.events.eventsFor(at.sessionId), turnId);
  if (!trees || !result) throw notFound("There is nothing to undo for that");
  const lost = [...trees.lost.values()].filter((f) => !f.later && (!file || f.path === file) && (f.kept || !result.shared));
  // His own edits after Stolos had stopped stay where they are.
  const later = [...trees.lost.values()].filter((f) => f.later && (!file || f.path === file));
  // The snapshots of a shared turn also hold what the other run did, so only a lost file comes back.
  if (result.shared && !lost.length) throw Object.assign(new Error("Another run changed files here at the same time, so this cannot be undone as one."), { status: 409 });
  const only = file ? [file] : undefined;
  const skip = [...trees.lost.values()].filter((f) => f.later).map((f) => f.path);
  const done = result.shared || (file && trees.lost.has(file)) ? { restored: [], kept: [] } : await at.snapshots.restore(at.project, trees.to, trees.from, only, skip);
  // The snapshots go first: a lost file may need the room something new took.
  const back = bringBack(at.snapshots.dataDir, at.project, turnId, lost);
  const restored = [...done.restored.filter((name) => !trees.lost.has(name)), ...back.restored];
  const kept = [
    ...done.kept.filter((k) => !trees.lost.has(k.path)),
    ...back.kept,
    ...later.map((f) => ({ path: f.path, why: "you changed it after Stolos had stopped" })),
  ];
  at.events.emit(at.sessionId, "result", { ...result, undo: { ready: Boolean(file) || kept.length > 0, done: { restored, kept } } });
  return { ok: kept.length === 0, restored, kept };
}
