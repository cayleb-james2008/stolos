import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, openNoFollowSync, openReadFileNoFollow, readBytesFromFd, uid } from "./util.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ToolState } from "./types.ts";
import { markEditStarted } from "./done-contract.ts";
import type { EngineContext, Runtime, SnapshotCtx, WriteCtx } from "./engine-types.ts";

const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

function snapshotLocation(projectPath: string, abs: string) {
  const rel = path.relative(projectPath, abs) || path.basename(abs);
  return { rel, keyRel: rel };
}

function readExistingForWrite(abs: string): { existed: boolean; beforeBytes: Buffer | null; stat: fs.Stats | null } {
  try {
    const opened = openReadFileNoFollow(abs);
    try {
      const stat = opened.stat;
      const beforeBytes = stat.size <= MAX_SNAPSHOT_BYTES ? readBytesFromFd(opened.fd, stat.size) : null;
      return { existed: true, beforeBytes, stat };
    } finally {
      fs.closeSync(opened.fd);
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
    return { existed: false, beforeBytes: null, stat: null };
  }
}

/** Read the bytes a tool write would replace. Returns null when the path is not a readable regular file. */
export function readSnapshotSource(abs: string): { beforeBytes: Buffer | null; existed: boolean } | null {
  try {
    const current = readExistingForWrite(abs);
    return { beforeBytes: current.beforeBytes, existed: current.existed };
  } catch {
    return null;
  }
}

export function discardSnapshot(
  ctx: Pick<WriteCtx, "store">,
  rt: Runtime,
  project: { path: string },
  abs: string,
  snapshotKey: string | null,
): void {
  if (!rt.turn) return;
  const { rel } = snapshotLocation(project.path, abs);
  const key = rt.turn.id + ":" + (snapshotKey || "") + ":" + rel;
  const id = rt.snapshotKeys.get(key);
  if (!id) return;
  rt.snapshotKeys.delete(key);
  try {
    ctx.store.deleteSnapshot(rt.sessionId, id);
  } catch {
    // snapshot failures must not break a write
  }
}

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
  const { rel } = snapshotLocation(project.path, abs);
  const key = rt.turn.id + ":" + (snapshotKey || "") + ":" + rel;
  const existingId = rt.snapshotKeys.get(key);
  if (existed && (!beforeBytes || beforeBytes.length > MAX_SNAPSHOT_BYTES)) {
    if (existingId) discardSnapshot(ctx, rt, project, abs, snapshotKey);
    return;
  }
  const id = existingId || uid("snap");
  try {
    ctx.store.saveSnapshot({
      id,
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
    rt.snapshotKeys.set(key, id);
  } catch {
    // snapshot failures must not break a write
  }
}

/** Snapshot fresh bytes at approval time, right before the engine is allowed to run a write tool. */
export function snapshotBeforeToolWrite(
  ctx: Pick<WriteCtx, "store" | "isDisposed" | "tick">,
  rt: Runtime,
  project: { path: string },
  abs: string,
  snapshotKey: string | null,
  kind: string | undefined,
): void {
  if (ctx.isDisposed() || !rt.turn || rt.turn.done) return;
  if (isSecretWorkspacePath(project.path, abs)) return;
  const source = readSnapshotSource(abs);
  if (!source) return;
  recordSnapshot(ctx, rt, project, abs, source.beforeBytes, source.existed, snapshotKey, kind);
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
  if (rt.turn && !rt.turn.done) {
    const contract = markEditStarted(project.path, rt.turn, ctx.tick());
    if (contract) ctx.emit?.(rt.sessionId, "done_contract", { turnId: rt.turn.id, done_contract: contract });
  }
  const current = readExistingForWrite(abs);
  let beforeBytes = current.beforeBytes;
  const beforeStat = current.stat;
  let existed = current.existed;
  if (!existed) {
    beforeBytes = null;
  }
  // Same bytes: the write is a no-op and must not be recorded as an edit or touch the file.
  if (beforeBytes !== null && beforeBytes.equals(Buffer.from(content, "utf8"))) {
    if (rt.turn && !rt.turn.done) discardSnapshot(ctx, rt, project, abs, snapshotKey || toolCallId || null);
    return;
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const mode = existed && beforeStat ? beforeStat.mode & 0o777 : 0o666;
  let tmpPath: string | null = null;
  let tmpFd: number | null = null;
  let renamed = false;
  try {
    for (let attempt = 0; attempt < 8 && tmpFd === null; attempt++) {
      const candidate = path.join(path.dirname(abs), ".stolos-write-" + process.pid + "-" + uid("tmp") + ".tmp");
      try {
        tmpFd = openNoFollowSync(
          candidate,
          fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL,
          mode,
        );
        tmpPath = candidate;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "EEXIST") continue;
        throw err;
      }
    }
    if (tmpFd === null || tmpPath === null) throw new Error("Could not create a temporary file");
    if (existed) fs.fchmodSync(tmpFd, mode);
    fs.writeFileSync(tmpFd, content, "utf8");
    fs.fsyncSync(tmpFd);
    if (existed && beforeStat) {
      // Prove the path still names the same inode we read before snapshotting or replacing it.
      const checked = openReadFileNoFollow(abs);
      try {
        if (checked.stat.dev !== beforeStat.dev || checked.stat.ino !== beforeStat.ino) {
          throw new Error("File changed while writing; refusing to overwrite");
        }
      } finally {
        fs.closeSync(checked.fd);
      }
    } else {
      let existsNow = false;
      try {
        fs.lstatSync(abs);
        existsNow = true;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      }
      if (existsNow) throw Object.assign(new Error("File changed while writing; refusing to overwrite"), { code: "EEXIST" });
    }
    fs.closeSync(tmpFd);
    tmpFd = null;
    fs.renameSync(tmpPath, abs);
    tmpPath = null;
    renamed = true;
  } finally {
    if (tmpFd !== null) {
      try {
        fs.closeSync(tmpFd);
      } catch {
        // ignore close failure while cleaning up
      }
    }
    if (!renamed && tmpPath) {
      try {
        fs.unlinkSync(tmpPath);
      } catch {
        // ignore missing temp file
      }
    }
  }
  if (rt.turn && !rt.turn.done) {
    recordSnapshot(ctx, rt, project, abs, beforeBytes, existed, snapshotKey || toolCallId || null, "edit");
    const rel = path.relative(project.path, abs) || path.basename(abs);
    const recorded = toolCallId && rt.turn.edits.some((e) => e.toolCallId === toolCallId && e.path === rel);
    if (!recorded) rt.turn.edits.push({ path: rel, at: ctx.tick(), kind: "edit", toolCallId: toolCallId || undefined });
  }
}

export function finishFsWriteTool(
  ctx: Pick<EngineContext, "emit">,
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
