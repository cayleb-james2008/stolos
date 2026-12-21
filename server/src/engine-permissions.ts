import path from "node:path";
import type { AcpConn } from "./acp.ts";
import { toolPaths } from "./diff.ts";
import { evaluatePermissionAsync } from "./policy.ts";
import { snapshotBeforeToolWrite } from "./engine-writes.ts";
import { finishFsWriteTool } from "./engine-tool-update.ts";
import { noteApprovalEvent } from "./evidence.ts";
import { isSecretWorkspacePath, isSecretWriteBlocked, resolveWithin } from "./util.ts";
import type { PermissionCtx, Runtime, TurnRuntime } from "./engine-types.ts";
import type { PermissionWaiter } from "./tools.ts";

export type PermissionPolicyFields = { source?: string; policyHash?: string };

export type PermissionSettlement = {
  conn?: AcpConn | null;
  turn?: TurnRuntime | null;
  requireLiveTurn?: boolean;
  cancelled: boolean;
  optionId?: string | null;
  policy?: PermissionPolicyFields;
  onLive?: (conn: AcpConn, w: PermissionWaiter) => void;
  fsFailedText?: string;
};

function livePermission(rt: Runtime, conn: AcpConn, turn: TurnRuntime | null | undefined): boolean {
  return rt.conn === conn && !conn.exited && !!turn && rt.turn === turn && !turn.done;
}

/** Claim a waiter once, answer only a live/current target, and emit one resolution event. */
export function settlePermission(
  ctx: Pick<PermissionCtx, "emit">,
  rt: Runtime,
  requestId: string,
  opts: PermissionSettlement,
): PermissionWaiter | null {
  const w = rt.permissions.get(requestId);
  if (!w) return null;
  rt.permissions.delete(requestId);
  const conn = opts.conn || null;
  const canRespond =
    !!conn &&
    rt.conn === conn &&
    !conn.exited &&
    (!opts.requireLiveTurn || livePermission(rt, conn, opts.turn));
  if (canRespond && opts.onLive && conn) {
    try {
      opts.onLive(conn, w);
    } catch {
      // The connection went away before the response was written.
    }
  }
  if (w.fsWrite && opts.fsFailedText) finishFsWriteTool(ctx, rt, w, "failed", opts.fsFailedText);
  const ev = ctx.emit(rt.sessionId, "permission.resolved", {
    requestId,
    optionId: opts.optionId || null,
    cancelled: opts.cancelled,
    ...(opts.policy || {}),
  });
  noteApprovalEvent(rt.turn, ev, w.toolCallId);
  return w;
}

export async function resolvePermission(
  ctx: PermissionCtx,
  sessionId: string,
  requestId: string,
  optionId: string | null,
): Promise<{ ok: boolean }> {
  const rt = ctx.getRuntime(sessionId);
  if (!rt || !rt.conn) throw new Error("Session is not connected");
  const conn = rt.conn;
  const turn = rt.turn;
  const w = rt.permissions.get(requestId);
  if (!w) throw new Error("No pending permission request: " + requestId);
  const decision = await evaluatePermissionAsync(w.options, optionId);
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  if (!livePermission(rt, conn, turn)) {
    settlePermission(ctx, rt, requestId, {
      cancelled: true,
      optionId: null,
      policy,
      fsFailedText: w.fsWrite ? "Write cancelled" : undefined,
    });
    return { ok: true };
  }
  if (w.fsWrite) {
    const settled = settlePermission(ctx, rt, requestId, {
      conn,
      turn,
      requireLiveTurn: true,
      cancelled: !decision.allowed,
      optionId: optionId || null,
      policy,
      onLive: (liveConn, waiter) => {
        const write = waiter.fsWrite!;
        if (decision.allowed) {
          const rec = ctx.store.getSession(sessionId);
          const project = rec ? ctx.store.getProject(rec.projectId) : undefined;
          try {
            if (!project || !rt.turn || rt.turn.done) throw new Error("No active turn for file write");
            const freshAbs = resolveWithin(project.path, write.path);
            if (!freshAbs) throw new Error("path outside workspace");
            if (isSecretWriteBlocked(project.path, freshAbs, write.path)) throw new Error("secret file cannot be written by the agent");
            ctx.performFsWrite(rt, project, freshAbs, write.content, waiter.toolCallId, waiter.toolCallId || "fs_perm_" + waiter.rpcId);
            liveConn.respond(waiter.rpcId, {});
            if (decision.always) rt.allowAllWrites = true;
            finishFsWriteTool({ emit: ctx.emit }, rt, waiter, "completed", "Wrote " + write.rel);
          } catch (err) {
            try {
              liveConn.respondError(waiter.rpcId, -32002, "write failed: " + String((err as Error).message || err));
            } catch {
              // connection closed during the write
            }
            finishFsWriteTool({ emit: ctx.emit }, rt, waiter, "failed", "Write failed");
          }
        } else {
          try {
            liveConn.respondError(waiter.rpcId, -32003, "Write denied by user");
          } catch {
            // connection closed before the denial
          }
          finishFsWriteTool({ emit: ctx.emit }, rt, waiter, "failed", "Write denied by user");
        }
      },
    });
    if (!settled) return { ok: true };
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
  const settled = settlePermission(ctx, rt, requestId, {
    conn,
    turn,
    requireLiveTurn: true,
    cancelled: !optionId || !chosen,
    optionId: optionId || null,
    policy,
    onLive: (liveConn, waiter) => {
      if (decision.allowed && waiter.mutationPath) {
        const recForSnap = ctx.store.getSession(sessionId);
        const projectForSnap = recForSnap ? ctx.store.getProject(recForSnap.projectId) : undefined;
        if (projectForSnap && rt.turn && !rt.turn.done) {
          const tool = waiter.toolCallId ? rt.tools.get(waiter.toolCallId) : undefined;
          const rawRel = tool ? toolPaths(tool.rawInput) : null;
          const lexical = rawRel ? path.resolve(projectForSnap.path, rawRel) : waiter.mutationPath;
          if (
            !isSecretWorkspacePath(projectForSnap.path, waiter.mutationPath) &&
            !isSecretWorkspacePath(projectForSnap.path, lexical)
          ) {
            snapshotBeforeToolWrite(
              { store: ctx.store, isDisposed: ctx.isDisposed, tick: ctx.tick },
              rt,
              projectForSnap,
              waiter.mutationPath,
              waiter.toolCallId,
              tool?.kind || tool?.name || "edit",
            );
          }
        }
      }
      liveConn.respond(waiter.rpcId, result);
      if (decision.allowed && waiter.mutationPath) {
        if (decision.always) rt.allowAllWrites = true;
        rt.approvedWritePaths.set(waiter.mutationPath, waiter.toolCallId);
      }
    },
  });
  if (!settled) return { ok: true };
  if (rt.turn) {
    const rec = ctx.store.updateSession(sessionId, { status: "running", updatedAt: Date.now() });
    if (rec) ctx.emit(sessionId, "session.updated", { session: rec });
  }
  return { ok: true };
}
