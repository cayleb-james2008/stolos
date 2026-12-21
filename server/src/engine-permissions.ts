import path from "node:path";
import type { AcpConn } from "./acp.ts";
import { toolPaths } from "./diff.ts";
import { allowOptionFor, runtimeDoorVerdict } from "./door.ts";
import { evaluatePermissionAsync } from "./policy.ts";
import { snapshotBeforeToolWrite } from "./engine-writes.ts";
import { isExecuteTool } from "./tools.ts";
import { captureWorkspaceSnapshot } from "./workspace-diff.ts";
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
  extra?: Record<string, unknown>;
  onLive?: (conn: AcpConn, w: PermissionWaiter) => void;
  fsFailedText?: string;
};

function livePermission(rt: Runtime, conn: AcpConn, turn: TurnRuntime | null | undefined): boolean {
  return rt.conn === conn && !conn.exited && !!turn && rt.turn === turn && !turn.done;
}

/** Drop a pending step snapshot when its permission is rejected or cancelled. */
export function clearApprovedStepSnapshot(rt: Runtime, turn: TurnRuntime | null | undefined, toolCallId: string | null | undefined): void {
  const target = turn || rt.turn;
  if (!target?.stepSnapshots || !toolCallId) return;
  target.stepSnapshots.delete(toolCallId);
  if (target.stepSnapshots.size === 0) target.stepSnapshots = undefined;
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
  const chosen = opts.optionId ? (w.options || []).find((o) => o.optionId === opts.optionId) : undefined;
  const allowedOption =
    !opts.cancelled &&
    !!opts.optionId &&
    (chosen ? String(chosen.kind || "").startsWith("allow") : /^allow/.test(opts.optionId));
  if (!allowedOption) clearApprovedStepSnapshot(rt, opts.turn, w.toolCallId);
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
    ...(opts.extra || {}),
  });
  noteApprovalEvent(rt.turn, ev, w.toolCallId);
  return w;
}

/** Capture the workspace just before an approved shell command runs, so its edits are a real diff. */
export function captureApprovedStepSnapshot(
  ctx: Pick<PermissionCtx, "store">,
  rt: Runtime,
  sessionId: string,
  waiter: PermissionWaiter,
): void {
  if (!waiter.toolCallId || !rt.turn || rt.turn.done) return;
  const tool = rt.tools.get(waiter.toolCallId);
  if (!tool || !isExecuteTool(tool)) return;
  const rec = ctx.store.getSession(sessionId);
  const project = rec ? ctx.store.getProject(rec.projectId) : undefined;
  if (!project) return;
  const snap = captureWorkspaceSnapshot(project.path);
  if (!snap) {
    clearApprovedStepSnapshot(rt, rt.turn, waiter.toolCallId);
    return;
  }
  if (!rt.turn.stepSnapshots) rt.turn.stepSnapshots = new Map();
  rt.turn.stepSnapshots.set(waiter.toolCallId, snap);
}

/** Snapshot a mutation target just before an approved tool (user or batch) runs. */
export function snapshotApprovedMutation(
  ctx: Pick<PermissionCtx, "store" | "tick"> & { isDisposed?: () => boolean },
  rt: Runtime,
  sessionId: string,
  waiter: PermissionWaiter,
): void {
  if (!waiter.mutationPath) return;
  const recForSnap = ctx.store.getSession(sessionId);
  const projectForSnap = recForSnap ? ctx.store.getProject(recForSnap.projectId) : undefined;
  if (!projectForSnap || !rt.turn || rt.turn.done) return;
  const tool = waiter.toolCallId ? rt.tools.get(waiter.toolCallId) : undefined;
  const rawRel = tool ? toolPaths(tool.rawInput) : null;
  const lexical = rawRel ? path.resolve(projectForSnap.path, rawRel) : waiter.mutationPath;
  if (isSecretWorkspacePath(projectForSnap.path, waiter.mutationPath) || isSecretWorkspacePath(projectForSnap.path, lexical)) {
    return;
  }
  snapshotBeforeToolWrite(
    { store: ctx.store, isDisposed: ctx.isDisposed || (() => false), tick: ctx.tick },
    rt,
    projectForSnap,
    waiter.mutationPath,
    waiter.toolCallId,
    tool?.kind || tool?.name || "edit",
  );
}

export async function resolvePermission(
  ctx: PermissionCtx,
  sessionId: string,
  requestId: string,
  optionId: string | null,
  opts: { grantReversible?: boolean } = {},
): Promise<{ ok: boolean }> {
  const rt = ctx.getRuntime(sessionId);
  if (!rt || !rt.conn) throw new Error("Session is not connected");
  const conn = rt.conn;
  const turn = rt.turn;
  const w = rt.permissions.get(requestId);
  if (!w) throw new Error("No pending permission request: " + requestId);
  const grant = opts.grantReversible === true;
  const chosenAllow = grant ? allowOptionFor(w.options) : null;
  if (grant && (!chosenAllow || (w.doorClass !== "reversible" && w.doorClass !== "read-only"))) {
    throw Object.assign(new Error("One-way doors need individual approval."), { status: 400 });
  }
  const effectiveOptionId = grant ? chosenAllow!.optionId : optionId;
  const decision = await evaluatePermissionAsync(w.options, effectiveOptionId, { action: w.action || null });
  const project = ctx.store.getProject(ctx.store.getSession(sessionId)?.projectId || "");
  const door = runtimeDoorVerdict(w.action, { doorClass: decision.doorClass, doorReason: decision.doorReason }, project?.path, turn);
  const doorClass = door.doorClass;
  const doorReason = door.doorReason;
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  if (!turn || !livePermission(rt, conn, turn)) {
    settlePermission(ctx, rt, requestId, {
      cancelled: true,
      optionId: null,
      policy,
      extra: { approval: "user_approval", doorClass, doorReason },
      fsFailedText: w.fsWrite ? "Write cancelled" : undefined,
    });
    return { ok: true };
  }
  let batch = false;
  let extra: Record<string, unknown> = { approval: "user_approval", doorClass, doorReason };
  if (grant) {
    if (doorClass !== "reversible" && doorClass !== "read-only") {
      throw Object.assign(new Error("One-way doors need individual approval."), { status: 400 });
    }
    if (!decision.allowed) {
      settlePermission(ctx, rt, requestId, {
        conn,
        turn,
        requireLiveTurn: true,
        cancelled: true,
        optionId: null,
        policy,
        extra,
        fsFailedText: w.fsWrite ? "Write denied by user" : undefined,
      });
      return { ok: true };
    }
    batch = true;
    const grantEv = ctx.emit(rt.sessionId, "permission.grant", { turnId: turn.id, requestId });
    turn.reversibleGrant = { grantedAt: Date.now(), requestId, eventSeq: grantEv.seq };
    extra = { approval: "batch_approval", doorClass, doorReason, batchGrantEventSeq: grantEv.seq };
  }
  if (w.fsWrite) {
    const settled = settlePermission(ctx, rt, requestId, {
      conn,
      turn,
      requireLiveTurn: true,
      cancelled: !decision.allowed,
      optionId: effectiveOptionId || null,
      policy,
      extra,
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
            if (decision.always && !batch) rt.allowAllWrites = true;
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
  const chosen = effectiveOptionId ? w.options.find((o) => o.optionId === effectiveOptionId) : undefined;
  const result = effectiveOptionId && chosen
    ? { outcome: { outcome: "selected", optionId: effectiveOptionId } }
    : { outcome: { outcome: "cancelled" } };
  const settled = settlePermission(ctx, rt, requestId, {
    conn,
    turn,
    requireLiveTurn: true,
    cancelled: !effectiveOptionId || !chosen,
    optionId: effectiveOptionId || null,
    policy,
    extra,
    onLive: (liveConn, waiter) => {
      if (decision.allowed) captureApprovedStepSnapshot(ctx, rt, sessionId, waiter);
      if (decision.allowed && waiter.mutationPath) {
        snapshotApprovedMutation(ctx, rt, sessionId, waiter);
      }
      liveConn.respond(waiter.rpcId, result);
      if (decision.allowed && waiter.mutationPath) {
        if (decision.always && !batch) rt.allowAllWrites = true;
        rt.approvedWritePaths.set(waiter.mutationPath, waiter.toolCallId);
      }
      if (decision.allowed && doorClass === "read-only") {
        turn.readOnly.push({
          command: waiter.action?.target || "",
          rule: doorReason,
          at: ctx.tick(),
          ...(waiter.toolCallId ? { toolCallId: waiter.toolCallId } : {}),
          approval: batch ? "batch_approval" : "user_approval",
          doorClass,
          doorReason,
        });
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
