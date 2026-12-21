import fs from "node:fs";
import path from "node:path";
import type { TurnUndoRec } from "./types.ts";
import { ensurePrivateDir, writePrivateFileSync } from "./util.ts";

const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export function undoDirFor(dir: string, sessionId: string): string {
  return path.join(dir, "undo", sessionId);
}

export function undoPathFor(dir: string, sessionId: string, turnId: string): string {
  return path.join(undoDirFor(dir, sessionId), turnId + ".json");
}

function normalizeUndo(raw: unknown, sessionId: string, turnId: string): TurnUndoRec | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<TurnUndoRec>;
  if (rec.sessionId !== sessionId || rec.turnId !== turnId || !Array.isArray(rec.files) || !Array.isArray(rec.notRestorable)) return null;
  return rec as TurnUndoRec;
}

export function saveTurnUndoFile(dir: string, rec: TurnUndoRec): TurnUndoRec {
  if (!SAFE_ID.test(rec.sessionId) || !SAFE_ID.test(rec.turnId)) throw new Error("Invalid turn undo id");
  ensurePrivateDir(dir);
  ensurePrivateDir(path.join(dir, "undo"));
  ensurePrivateDir(undoDirFor(dir, rec.sessionId));
  const target = undoPathFor(dir, rec.sessionId, rec.turnId);
  const tmp = target + ".tmp";
  writePrivateFileSync(tmp, JSON.stringify(rec));
  fs.renameSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // best effort; the temp file was already private
  }
  return rec;
}

export function getTurnUndoFile(dir: string, sessionId: string, turnId: string): TurnUndoRec | null {
  if (!SAFE_ID.test(sessionId) || !SAFE_ID.test(turnId)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(undoPathFor(dir, sessionId, turnId), "utf8"));
    return normalizeUndo(raw, sessionId, turnId);
  } catch {
    return null;
  }
}

export function deleteUndoSessionFiles(dir: string, sessionId: string): void {
  if (!SAFE_ID.test(sessionId)) return;
  try {
    fs.rmSync(undoDirFor(dir, sessionId), { recursive: true, force: true });
  } catch {
    // folder may not exist
  }
}
