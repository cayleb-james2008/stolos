import { evaluatePermissionAsync } from "./policy.ts";
import type { PermissionWaiter } from "./tools.ts";
import { isSecretWriteBlocked, resolveWithin } from "./util.ts";
import type { Store } from "./store.ts";
import type { Runtime } from "./engine-types.ts";
import type { EngineEmit } from "./engine-recovery.ts";

export type PermissionCtx = {
  store: Store;
  emit: EngineEmit;
  getRuntime: (sessionId: string) => Runtime | undefined;
  performFsWrite: (
    rt: Runtime,
    project: { path: string },
    abs: string,
    content: string,
    toolCallId?: string | null,
    snapshotKey?: string | null,
  ) => void;
  finishFsWriteTool: (rt: Runtime, w: PermissionWaiter, status: "completed" | "failed", text: string) => void;
};

export async function resolvePermission(
  ctx: PermissionCtx,
  sessionId: string,
  requestId: string,
  optionId: string | null,
): Promise<{ ok: boolean }> {
  const rt = ctx.getRuntime(sessionId);
  if (!rt || !rt.conn) throw new Error("Session is not connected");
  const w = rt.permissions.get(requestId);
  if (!w) throw new Error("No pending permission request: " + requestId);
  rt.permissions.delete(requestId);
  const decision = await evaluatePermissionAsync(w.options, optionId);
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  if (w.fsWrite) {
    if (decision.allowed) {
      const rec = ctx.store.getSession(sessionId);
      const project = rec ? ctx.store.getProject(rec.projectId) : undefined;
      try {
        if (!project || !rt.turn || rt.turn.done) throw new Error("No active turn for file write");
        const freshAbs = resolveWithin(project.path, w.fsWrite.path);
        if (!freshAbs) throw new Error("path outside workspace");
        if (isSecretWriteBlocked(project.path, freshAbs, w.fsWrite.path)) throw new Error("secret file cannot be written by the agent");
        ctx.performFsWrite(rt, project, freshAbs, w.fsWrite.content, w.toolCallId, w.toolCallId || "fs_perm_" + w.rpcId);
        rt.conn.respond(w.rpcId, {});
        if (decision.always) rt.allowAllWrites = true;
        ctx.finishFsWriteTool(rt, w, "completed", "Wrote " + w.fsWrite.rel);
      } catch (err) {
        rt.conn.respondError(w.rpcId, -32002, "write failed: " + String((err as Error).message || err));
        ctx.finishFsWriteTool(rt, w, "failed", "Write failed");
      }
    } else {
      rt.conn.respondError(w.rpcId, -32003, "Write denied by user");
      ctx.finishFsWriteTool(rt, w, "failed", "Write denied by user");
    }
    ctx.emit(sessionId, "permission.resolved", { requestId, optionId: optionId || null, cancelled: !decision.allowed, ...policy });
    if (rt.turn) {
      const rec = ctx.store.updateSession(sessionId, { status: "running", updatedAt: Date.now() });
      if (rec) ctx.emit(sessionId, "session.updated", { session: rec });
    }
    return { ok: true };
  }
  const chosen = optionId ? w.options.find((o) => o.optionId === optionId) : undefined;
  const result = optionId && chosen
    ? { outcome: { outcome: "selected", optionId } }
    : { outcome: { outcome: "cancelled" } };
  rt.conn.respond(w.rpcId, result);
  if (decision.allowed && w.mutationPath) {
    if (decision.always) rt.allowAllWrites = true;
    rt.approvedWritePaths.set(w.mutationPath, w.toolCallId);
  }
  ctx.emit(sessionId, "permission.resolved", { requestId, optionId: optionId || null, cancelled: !optionId || !chosen, ...policy });
  if (rt.turn) {
    const rec = ctx.store.updateSession(sessionId, { status: "running", updatedAt: Date.now() });
    if (rec) ctx.emit(sessionId, "session.updated", { session: rec });
  }
  return { ok: true };
}
