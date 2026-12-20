import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, openNoFollowSync, openReadFileNoFollow, readBytesFromFd, uid } from "./util.ts";
import type { Store } from "./store.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ToolState } from "./types.ts";
import type { Runtime } from "./engine-types.ts";
import type { EngineEmit } from "./engine-recovery.ts";

export type WriteCtx = {
  store: Store;
  isDisposed: () => boolean;
  tick: () => number;
};

export function recordSnapshot(
  ctx: WriteCtx,
  rt: Runtime,
  project: { path: string },
  abs: string,
  beforeBytes: Buffer | null,
  existed: boolean,
  snapshotKey: string | null,
  kind: string | undefined,
): void {
  if (ctx.isDisposed() || !rt.turn || rt.turn.done) return;
  if (isSecretWorkspacePath(project.path, abs)) return;
  if (existed && (!beforeBytes || beforeBytes.length > 2 * 1024 * 1024)) return;
  const rel = path.relative(project.path, abs) || path.basename(abs);
  const key = rt.turn.id + ":" + (snapshotKey || "") + ":" + rel;
  if (rt.snapshotKeys.has(key)) return;
  rt.snapshotKeys.add(key);
  try {
    ctx.store.saveSnapshot({
      id: uid("snap"),
      sessionId: rt.sessionId,
      path: rel,
      existed,
      beforeBase64: existed && beforeBytes ? beforeBytes.toString("base64") : null,
      size: existed && beforeBytes ? beforeBytes.length : 0,
      at: ctx.tick(),
      turnId: rt.turn.id,
      ...(snapshotKey ? { toolCallId: snapshotKey } : {}),
      ...(kind ? { kind } : {}),
    });
  } catch {
    // snapshot failures must not break a write
  }
}

export function performFsWrite(
  ctx: WriteCtx,
  rt: Runtime,
  project: { path: string },
  abs: string,
  content: string,
  toolCallId?: string | null,
  snapshotKey?: string | null,
): void {
  if (isSecretWorkspacePath(project.path, abs)) throw new Error("secret file cannot be written by the agent");
  let beforeBytes: Buffer | null = null;
  let beforeStat: fs.Stats | null = null;
  let existed = false;
  try {
    const opened = openReadFileNoFollow(abs);
    try {
      existed = true;
      beforeStat = opened.stat;
      // Only read the old bytes when they can be snapshotted (2 MB cap, as in recordSnapshot);
      // reading a huge target whole just to compare would stall the daemon.
      if (opened.stat.size <= 2 * 1024 * 1024) beforeBytes = readBytesFromFd(opened.fd, opened.stat.size);
    } finally {
      fs.closeSync(opened.fd);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
    existed = false;
    beforeBytes = null;
    beforeStat = null;
  }
  // Same bytes: the write is a no-op and must not be recorded as an edit or touch the file.
  if (beforeBytes !== null && beforeBytes.equals(Buffer.from(content, "utf8"))) return;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  // Open the final target without following symlinks and prove it is the same file we checked
  // before snapshotting or writing, so a swap between the check and the open is refused.
  const flags = fs.constants.O_WRONLY | (existed ? 0 : fs.constants.O_CREAT | fs.constants.O_EXCL);
  const outFd = openNoFollowSync(abs, flags, 0o666);
  try {
    const outStat = fs.fstatSync(outFd);
    if (!outStat.isFile()) throw new Error("Not a file");
    if (existed && beforeStat && (outStat.dev !== beforeStat.dev || outStat.ino !== beforeStat.ino)) {
      throw new Error("File changed while writing; refusing to overwrite");
    }
    // Snapshot first so a partial/failed write still leaves a way back.
    if (rt.turn && !rt.turn.done) {
      recordSnapshot(ctx, rt, project, abs, beforeBytes, existed, snapshotKey || toolCallId || null, "edit");
    }
    if (existed) fs.ftruncateSync(outFd, 0);
    fs.writeFileSync(outFd, content, "utf8");
  } finally {
    fs.closeSync(outFd);
  }
  if (rt.turn && !rt.turn.done) {
    const rel = path.relative(project.path, abs) || path.basename(abs);
    const recorded = toolCallId && rt.turn.edits.some((e) => e.toolCallId === toolCallId && e.path === rel);
    if (!recorded) rt.turn.edits.push({ path: rel, at: ctx.tick(), kind: "edit", toolCallId: toolCallId || undefined });
  }
}

export function finishFsWriteTool(
  ctx: { emit: EngineEmit },
  rt: Runtime,
  w: PermissionWaiter,
  status: "completed" | "failed",
  text: string,
): void {
  const id = w.fsToolId || "fs_" + w.rpcId;
  const existing = rt.tools.get(id);
  if (!existing) return;
  const updated: ToolState = {
    ...existing,
    status,
    content: [{ type: "content", content: { type: "text", text } }],
  };
  rt.tools.set(id, updated);
  ctx.emit(rt.sessionId, "tool.update", { tool: updated });
}

export type SnapshotCtx = {
  store: Store;
  emit: EngineEmit;
  isRuntimeBusy: (sessionId: string) => boolean;
};

export function restoreSnapshot(
  ctx: SnapshotCtx,
  sessionId: string,
  snapshotId: string,
): { ok: boolean; path: string } {
  const rec = ctx.store.getSession(sessionId);
  if (!rec) throw Object.assign(new Error("Unknown session"), { status: 404 });
  const snap = ctx.store.getSnapshot(sessionId, snapshotId);
  if (!snap) throw Object.assign(new Error("Unknown snapshot"), { status: 404 });
  const project = ctx.store.getProject(rec.projectId);
  if (!project) throw Object.assign(new Error("Unknown project"), { status: 404 });
  if (ctx.isRuntimeBusy(sessionId)) {
    throw Object.assign(new Error("A turn is running in this run; wait for it to finish before restoring a snapshot"), { status: 409 });
  }
  let realRoot: string;
  try {
    if (!fs.statSync(project.path).isDirectory()) throw new Error("not a directory");
    realRoot = fs.realpathSync(project.path);
  } catch {
    throw Object.assign(new Error("Workspace folder no longer exists: " + project.path), { status: 400 });
  }
  const abs = path.resolve(realRoot, snap.path);
  if (abs === realRoot || !abs.startsWith(realRoot + path.sep)) {
    throw Object.assign(new Error("Snapshot path is outside the workspace"), { status: 400 });
  }
  if (isSecretWorkspacePath(realRoot, abs)) throw Object.assign(new Error("secret file cannot be restored"), { status: 400 });
  // Refuse if any existing component along the path is a symlink (a real file replaced by a link
  // to a sibling must not overwrite/unlink that sibling).
  let cur = realRoot;
  for (const seg of path.relative(realRoot, abs).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) throw Object.assign(new Error("Snapshot path now contains a symlink"), { status: 400 });
      if (st.isDirectory() && cur === abs) throw Object.assign(new Error("Snapshot path is now a folder"), { status: 400 });
    } catch (err) {
      if ((err as { status?: number }).status) throw err;
      break; // remaining components do not exist yet
    }
  }
  if (snap.existed) {
    const before = snap.beforeBase64;
    if (typeof before !== "string") {
      throw Object.assign(new Error("Snapshot data is missing or corrupt; the file was left unchanged"), { status: 400 });
    }
    const bytes = Buffer.from(before, "base64");
    if ((snap.size ?? 0) > 0 && bytes.length !== snap.size) {
      throw Object.assign(new Error("Snapshot data is corrupt (size mismatch); the file was left unchanged"), { status: 400 });
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const flags = fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_TRUNC;
    const outFd = openNoFollowSync(abs, flags, 0o666);
    try {
      if (!fs.fstatSync(outFd).isFile()) throw new Error("Not a file");
      fs.writeFileSync(outFd, bytes);
    } finally {
      fs.closeSync(outFd);
    }
  } else if (fs.existsSync(abs)) {
    fs.unlinkSync(abs);
  }
  ctx.emit(sessionId, "notice", { text: "Restored " + snap.path + " to its state before the edit.", tone: "info" });
  return { ok: true, path: snap.path };
}
