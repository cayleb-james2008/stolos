import fs from "node:fs";
import path from "node:path";
import type { SnapshotMeta, SnapshotRec } from "./types.ts";
import { ensurePrivateDir, writePrivateFileSync } from "./util.ts";

export const SAFE_ID = /^[A-Za-z0-9_-]+$/;

export function snapshotsDirFor(dir: string, sessionId: string): string {
  return path.join(dir, "snapshots", sessionId);
}

export function snapshotPathFor(dir: string, sessionId: string, snapshotId: string): string {
  return path.join(snapshotsDirFor(dir, sessionId), snapshotId + ".json");
}

export function saveSnapshotFile(dir: string, rec: SnapshotRec): SnapshotRec {
  if (!SAFE_ID.test(rec.sessionId) || !SAFE_ID.test(rec.id)) throw new Error("Invalid snapshot id");
  ensurePrivateDir(dir);
  ensurePrivateDir(path.join(dir, "snapshots"));
  ensurePrivateDir(snapshotsDirFor(dir, rec.sessionId));
  const tmp = snapshotPathFor(dir, rec.sessionId, rec.id) + ".tmp";
  writePrivateFileSync(tmp, JSON.stringify(rec));
  const target = snapshotPathFor(dir, rec.sessionId, rec.id);
  fs.renameSync(tmp, target);
  try {
    fs.chmodSync(target, 0o600);
  } catch {
    // The temp file was 0600; chmod is a best-effort safeguard.
  }
  return rec;
}

function normalizeSnapshot(raw: unknown, sessionId: string, snapshotId: string): SnapshotRec | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Partial<SnapshotRec> & { before?: string | null; id?: string; sessionId?: string; path?: string };
  if (rec.id !== snapshotId || rec.sessionId !== sessionId || typeof rec.path !== "string") return null;
  let beforeBase64: string | null = typeof rec.beforeBase64 === "string" ? rec.beforeBase64 : null;
  if (beforeBase64 === null && typeof rec.before === "string") {
    beforeBase64 = Buffer.from(rec.before, "utf8").toString("base64");
  } else if (rec.beforeBase64 === null) {
    beforeBase64 = null;
  }
  const normalized: SnapshotRec = {
    id: snapshotId,
    sessionId,
    path: rec.path,
    existed: Boolean(rec.existed),
    beforeBase64,
    size: typeof rec.size === "number" ? rec.size : beforeBase64 ? Buffer.byteLength(beforeBase64, "base64") : 0,
    at: typeof rec.at === "number" ? rec.at : 0,
    ...(typeof rec.turnId === "string" ? { turnId: rec.turnId } : {}),
    ...(typeof rec.toolCallId === "string" ? { toolCallId: rec.toolCallId } : {}),
    ...(typeof rec.kind === "string" ? { kind: rec.kind } : {}),
  };
  return normalized;
}

export function listSnapshotFiles(dir: string, sessionId: string): SnapshotMeta[] {
  if (!SAFE_ID.test(sessionId)) return [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(snapshotsDirFor(dir, sessionId));
  } catch {
    return [];
  }
  const out: SnapshotMeta[] = [];
  for (const name of names) {
    if (!name.endsWith(".json")) continue;
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(snapshotsDirFor(dir, sessionId), name), "utf8"));
      const rec = normalizeSnapshot(raw, sessionId, name.slice(0, -5));
      if (!rec) continue;
      const { beforeBase64: _omit, ...meta } = rec;
      out.push(meta);
    } catch {
      // ignore corrupt snapshot
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
}

export function deleteSnapshotFile(dir: string, sessionId: string, snapshotId: string): boolean {
  if (!SAFE_ID.test(sessionId) || !SAFE_ID.test(snapshotId)) return false;
  try {
    fs.unlinkSync(snapshotPathFor(dir, sessionId, snapshotId));
    return true;
  } catch {
    return false;
  }
}

export function getSnapshotFile(dir: string, sessionId: string, snapshotId: string): SnapshotRec | null {
  if (!SAFE_ID.test(sessionId) || !SAFE_ID.test(snapshotId)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(snapshotPathFor(dir, sessionId, snapshotId), "utf8"));
    return normalizeSnapshot(raw, sessionId, snapshotId);
  } catch {
    return null;
  }
}
