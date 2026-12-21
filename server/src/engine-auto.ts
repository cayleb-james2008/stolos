import { allowOptionFor, grantCoversForTurn, reversibleFilesForTurn, runtimeDoorVerdict } from "./door.ts";
import { evaluatePermissionAsync } from "./policy.ts";
import { settlePermission, snapshotApprovedMutation } from "./engine-permissions.ts";
import { finishFsWriteTool } from "./engine-tool-update.ts";
import { noteApprovalEvent } from "./evidence.ts";
import { isSecretWriteBlocked, resolveWithin } from "./util.ts";
import type { PermissionWaiter } from "./tools.ts";
import type { ToolState } from "./types.ts";
import type { RequestCtx, Runtime, TurnRuntime } from "./engine-types.ts";

/** Emit the normal individual permission request card data (used when no grant applies or fail closed). */
export function emitPermissionRequest(
  ctx: Pick<RequestCtx, "store" | "emit">,
  rt: Runtime,
  waiter: PermissionWaiter,
  projectPath: string | undefined,
  tool: ToolState | null,
): void {
  const rec = ctx.store.getSession(rt.sessionId);
  if (rec && rt.turn) {
    const updated = ctx.store.updateSession(rt.sessionId, { status: "attention", updatedAt: Date.now() });
    if (updated) ctx.emit(rt.sessionId, "session.updated", { session: updated });
  }
  const files = projectPath && waiter.doorClass === "reversible" ? reversibleFilesForTurn(rt, projectPath, waiter.fsWrite?.rel) : [];
  const grantCovers = waiter.doorClass === "reversible" ? grantCoversForTurn(rt, waiter, tool) : undefined;
  ctx.emit(rt.sessionId, "permission.request", {
    requestId: waiter.requestId,
    toolCallId: waiter.toolCallId,
    tool,
    toolCall: tool,
    options: waiter.options,
    ...(waiter.doorClass ? { doorClass: waiter.doorClass, doorReason: waiter.doorReason } : {}),
    ...(files.length ? { reversibleFiles: files } : {}),
    ...(grantCovers ? { grantCovers } : {}),
  });
}

/** Auto-answer an engine permission request under the turn's reversible grant, or fail closed to a card. */
export async function autoAllowEnginePermission(
  ctx: RequestCtx,
  rt: Runtime,
  requestId: string,
  turn: TurnRuntime,
  tool: ToolState | null,
): Promise<void> {
  const w = rt.permissions.get(requestId);
  const conn = rt.conn;
  if (!w || !conn) return;
  const chosen = allowOptionFor(w.options);
  if (!chosen) {
    w.doorClass = "one-way";
    w.doorReason = "The engine offered no allow option; cannot approve automatically.";
    emitPermissionRequest(ctx, rt, w, ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "")?.path, tool);
    return;
  }
  const decision = await evaluatePermissionAsync(w.options, chosen.optionId, { action: w.action || null });
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  const door = runtimeDoorVerdict(w.action, { doorClass: decision.doorClass, doorReason: decision.doorReason }, project?.path, turn);
  if (rt.conn !== conn || conn.exited || rt.turn !== turn || turn.done) {
    settlePermission({ emit: ctx.emit }, rt, requestId, {
      cancelled: true,
      optionId: null,
      requireLiveTurn: true,
      extra: { approval: "user_approval", doorClass: door.doorClass, doorReason: door.doorReason },
    });
    return;
  }
  if (!decision.allowed || door.doorClass !== "reversible" || !rt.permissions.has(requestId)) {
    if (!rt.permissions.has(requestId)) return;
    w.doorClass = door.doorClass;
    w.doorReason = door.doorReason;
    emitPermissionRequest(ctx, rt, w, project?.path, tool);
    return;
  }
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  const result = { outcome: { outcome: "selected", optionId: chosen.optionId } };
  settlePermission({ emit: ctx.emit }, rt, requestId, {
    conn,
    turn,
    requireLiveTurn: true,
    cancelled: false,
    optionId: chosen.optionId,
    policy,
    extra: { approval: "batch_approval", doorClass: door.doorClass, doorReason: door.doorReason },
    onLive: (liveConn, waiter) => {
      snapshotApprovedMutation({ store: ctx.store, tick: ctx.tick }, rt, rt.sessionId, waiter);
      liveConn.respond(waiter.rpcId, result);
      if (waiter.mutationPath) rt.approvedWritePaths.set(waiter.mutationPath, waiter.toolCallId);
    },
  });
}

/** Auto-allow an allowlisted read-only shell command; a grant records batch_approval, otherwise auto_approval. */
export async function autoAllowReadOnly(
  ctx: RequestCtx,
  rt: Runtime,
  requestId: string,
  turn: TurnRuntime,
  tool: ToolState | null,
): Promise<void> {
  const w = rt.permissions.get(requestId);
  const conn = rt.conn;
  if (!w || !conn) return;
  const chosen = allowOptionFor(w.options);
  if (!chosen) {
    w.doorClass = "one-way";
    w.doorReason = "The engine offered no allow option; cannot approve automatically.";
    emitPermissionRequest(ctx, rt, w, ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "")?.path, tool);
    return;
  }
  const decision = await evaluatePermissionAsync(w.options, chosen.optionId, { action: w.action || null });
  if (rt.conn !== conn || conn.exited || rt.turn !== turn || turn.done || !rt.permissions.has(requestId)) {
    settlePermission({ emit: ctx.emit }, rt, requestId, {
      cancelled: true,
      optionId: null,
      requireLiveTurn: true,
      extra: { approval: "user_approval", doorClass: decision.doorClass, doorReason: decision.doorReason },
    });
    return;
  }
  if (!decision.allowed || decision.doorClass !== "read-only") {
    w.doorClass = decision.doorClass;
    w.doorReason = decision.doorReason;
    const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
    emitPermissionRequest(ctx, rt, w, project?.path, tool);
    return;
  }
  const grant = turn.reversibleGrant;
  const approval = grant ? "batch_approval" : "auto_approval";
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  const command = w.action?.target || "";
  const rule = decision.doorReason;
  const result = { outcome: { outcome: "selected", optionId: chosen.optionId } };
  settlePermission({ emit: ctx.emit }, rt, requestId, {
    conn,
    turn,
    requireLiveTurn: true,
    cancelled: false,
    optionId: chosen.optionId,
    policy,
    extra: {
      approval,
      doorClass: decision.doorClass,
      doorReason: decision.doorReason,
      ...(grant ? { batchGrantEventSeq: grant.eventSeq } : {}),
    },
    onLive: (liveConn, waiter) => {
      liveConn.respond(waiter.rpcId, result);
      turn.readOnly.push({
        command,
        rule,
        at: ctx.tick(),
        ...(waiter.toolCallId ? { toolCallId: waiter.toolCallId } : {}),
        approval,
        doorClass: decision.doorClass,
        doorReason: decision.doorReason,
      });
    },
  });
}

/** Auto-allow a client fs write under the turn's reversible grant, or fail closed to a card. */
export async function autoAllowFsWrite(
  ctx: RequestCtx,
  rt: Runtime,
  requestId: string,
  turn: TurnRuntime,
  waiter: PermissionWaiter,
): Promise<void> {
  const conn = rt.conn;
  const project = ctx.store.getProject(ctx.store.getSession(rt.sessionId)?.projectId || "");
  if (!conn || !project || !waiter.fsWrite) return;
  const chosen = allowOptionFor(waiter.options);
  if (!chosen) {
    waiter.doorClass = "one-way";
    waiter.doorReason = "No allow option was offered; cannot approve automatically.";
    emitPermissionRequest(ctx, rt, waiter, project.path, rt.tools.get(waiter.fsToolId || "") || null);
    return;
  }
  const decision = await evaluatePermissionAsync(waiter.options, chosen.optionId, { action: waiter.action || null });
  if (rt.conn !== conn || conn.exited || rt.turn !== turn || turn.done || !rt.permissions.has(requestId)) {
    settlePermission({ emit: ctx.emit }, rt, requestId, {
      cancelled: true,
      optionId: null,
      requireLiveTurn: true,
      extra: { approval: "user_approval", doorClass: decision.doorClass, doorReason: decision.doorReason },
      fsFailedText: waiter.fsWrite ? "Write cancelled" : undefined,
    });
    return;
  }
  if (!decision.allowed || decision.doorClass !== "reversible") {
    waiter.doorClass = decision.doorClass;
    waiter.doorReason = decision.doorReason;
    emitPermissionRequest(ctx, rt, waiter, project.path, rt.tools.get(waiter.fsToolId || "") || null);
    return;
  }
  const policy = { source: decision.source, ...(decision.policyHash ? { policyHash: decision.policyHash } : {}) };
  const ev = ctx.emit(rt.sessionId, "permission.resolved", {
    requestId,
    optionId: chosen.optionId,
    cancelled: false,
    ...policy,
    approval: "batch_approval",
    doorClass: decision.doorClass,
    doorReason: decision.doorReason,
  });
  noteApprovalEvent(turn, ev, waiter.toolCallId);
  rt.permissions.delete(requestId);
  const write = waiter.fsWrite;
  try {
    const freshAbs = resolveWithin(project.path, write.path);
    if (!freshAbs) throw new Error("path outside workspace");
    if (isSecretWriteBlocked(project.path, freshAbs, write.path)) throw new Error("secret file cannot be written by the agent");
    ctx.performFsWrite(rt, project, freshAbs, write.content, waiter.toolCallId, waiter.toolCallId || "fs_perm_" + waiter.rpcId);
    conn.respond(waiter.rpcId, {});
    finishFsWriteTool({ emit: ctx.emit }, rt, waiter, "completed", "Wrote " + write.rel);
  } catch (err) {
    try {
      conn.respondError(waiter.rpcId, -32002, "write failed: " + String((err as Error).message || err));
    } catch {
      // connection closed during the write
    }
    finishFsWriteTool({ emit: ctx.emit }, rt, waiter, "failed", "Write failed");
  }
}
