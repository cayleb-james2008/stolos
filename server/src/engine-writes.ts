import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, uid } from "./util.ts";
import type { Store } from "./store.ts";
import type { Runtime } from "./engine-types.ts";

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
  let existed = false;
  try {
    existed = true;
    // Only read the old bytes when they can be snapshotted (2 MB cap, as in recordSnapshot);
    // reading a huge target whole just to compare would stall the daemon.
    if (fs.statSync(abs).size <= 2 * 1024 * 1024) beforeBytes = fs.readFileSync(abs);
  } catch {
    existed = false;
    beforeBytes = null;
  }
  // Same bytes: the write is a no-op and must not be recorded as an edit or touch the file.
  if (beforeBytes !== null && beforeBytes.equals(Buffer.from(content, "utf8"))) return;
  // Snapshot first so a partial/failed write still leaves a way back.
  if (rt.turn && !rt.turn.done) {
    recordSnapshot(ctx, rt, project, abs, beforeBytes, existed, snapshotKey || toolCallId || null, "edit");
  }
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content, "utf8");
  if (rt.turn && !rt.turn.done) {
    const rel = path.relative(project.path, abs) || path.basename(abs);
    const recorded = toolCallId && rt.turn.edits.some((e) => e.toolCallId === toolCallId && e.path === rel);
    if (!recorded) rt.turn.edits.push({ path: rel, at: ctx.tick(), kind: "edit", toolCallId: toolCallId || undefined });
  }
}
