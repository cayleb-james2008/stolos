import type { AcpConn } from "./acp.ts";
import type { ConfigOption, SessionRec } from "./types.ts";
import { failOpenTool, isOpenToolStatus } from "./tool-recovery.ts";
import type { Runtime, RuntimeCtx } from "./engine-types.ts";
import { settlePermission } from "./engine-permissions.ts";

export function newRuntime(rec: SessionRec): Runtime {
  return {
    sessionId: rec.id,
    conn: null,
    connecting: null,
    fxSessionId: rec.fxSessionId,
    capabilities: null,
    configOptions: [],
    commands: [],
    unknownUpdateVariants: new Set(),
    tools: new Map(),
    turn: null,
    permissions: new Map(),
    steers: new Set(),
    notices: [],
    approvedWritePaths: new Map(),
    allowAllWrites: false,
    idleTimer: null,
    cancelTimer: null,
    detaching: false,
    busy: 0,
    promptInFlight: false,
    closing: false,
    creating: false,
    snapshotKeys: new Map(),
    autonomy: null,
  };
}

export function clearIdle(rt: Runtime): void {
  if (rt.idleTimer) {
    clearTimeout(rt.idleTimer);
    rt.idleTimer = null;
  }
}

export function clearCancel(rt: Runtime): void {
  if (rt.cancelTimer) {
    clearTimeout(rt.cancelTimer);
    rt.cancelTimer = null;
  }
}

/** Mark tool steps that were still pending/in_progress when their turn stopped as failed. */
export function failOpenTools(ctx: Pick<RuntimeCtx, "emit">, rt: Runtime, reason: string): void {
  for (const [toolCallId, tool] of [...rt.tools]) {
    if (!isOpenToolStatus(tool.status)) continue;
    const failed = failOpenTool(tool, reason);
    rt.tools.set(toolCallId, failed);
    ctx.emit(rt.sessionId, "tool.update", { tool: failed });
  }
}

/** Abort and forget any pending steer requests (timeout/cancel/close/turn end). */
export function cancelPendingSteers(rt: Runtime): void {
  for (const controller of [...rt.steers]) {
    rt.steers.delete(controller);
    controller.abort();
  }
}

/** Answer any permission still waiting when a turn ends so no stale card blocks the runtime. */
export function resolvePendingPermissions(ctx: Pick<RuntimeCtx, "emit">, rt: Runtime): void {
  const conn = rt.conn;
  for (const requestId of [...rt.permissions.keys()]) {
    settlePermission(ctx, rt, requestId, {
      conn,
      cancelled: true,
      optionId: null,
      fsFailedText: "Turn ended before the write was answered",
      onLive: (liveConn, w) => {
        if (w.fsWrite) liveConn.respondError(w.rpcId, -32003, "Turn ended before the request was answered");
        else liveConn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      },
    });
  }
}

/** Keep a cancelled turn from wedging forever if the engine ignores session/cancel. */
export function armCancelGrace(ctx: RuntimeCtx, rt: Runtime): void {
  const turn = rt.turn;
  if (!turn || turn.done || ctx.cancelGraceMs <= 0) return;
  clearCancel(rt);
  const timer = setTimeout(() => {
    if (rt.cancelTimer === timer) rt.cancelTimer = null;
    if (ctx.isDisposed() || rt.turn !== turn || turn.done) return;
    const conn = rt.conn;
    ctx.finishBrokenTurn(rt, "cancelled", "idle");
    if (conn) {
      if (rt.conn === conn) rt.conn = null;
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
    ctx.emit(rt.sessionId, "notice", {
      text: "The engine did not stop in time; Fleet detached it. The next prompt resumes the run.",
      tone: "warn",
    });
    if (!ctx.isDisposed()) scheduleIdle(ctx, rt);
  }, ctx.cancelGraceMs);
  timer.unref?.();
  rt.cancelTimer = timer;
}

/** Close an idle engine connection to free the fx child process; the next prompt resumes the session. */
export function scheduleIdle(ctx: RuntimeCtx, rt: Runtime): void {
  clearIdle(rt);
  if (ctx.isDisposed() || ctx.idleMs <= 0 || rt.closing) return;
  if ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0) return;
  const conn = rt.conn;
  if (!conn || conn.exited) return;
  const timer = setTimeout(() => {
    if (rt.idleTimer !== timer) return;
    rt.idleTimer = null;
    if (!ctx.isCurrentRuntime(rt) || rt.conn !== conn || rt.closing) return;
    evictIdle(ctx, rt, conn);
  }, ctx.idleMs);
  timer.unref?.();
  rt.idleTimer = timer;
}

export function evictIdle(ctx: RuntimeCtx, rt: Runtime, conn: AcpConn): void {
  if (ctx.isDisposed() || rt.closing || !ctx.isCurrentRuntime(rt) || rt.conn !== conn) return;
  if ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0) {
    scheduleIdle(ctx, rt);
    return;
  }
  if (conn.exited) return;
  rt.detaching = true;
  rt.conn = null;
  rt.tools = new Map();
  try {
    conn.close();
  } catch {
    // ignore
  }
  // Detach only: fx keeps its saved session so session/resume works next time.
}

export function applyConfig(
  ctx: Pick<RuntimeCtx, "store" | "isDisposed" | "emit">,
  rt: Runtime,
  res: any,
  emit: boolean,
): void {
  if (ctx.isDisposed()) return;
  const rec = ctx.store.getSession(rt.sessionId);
  if (!rec) return;
  if (Array.isArray(res?.configOptions)) {
    rt.configOptions = res.configOptions as ConfigOption[];
    const pick = (id: string) => rt.configOptions.find((o) => o.id === id)?.currentValue;
    const patch: Partial<SessionRec> = {};
    const model = pick("model");
    const provider = pick("provider");
    const mode = pick("mode");
    if (model) patch.model = model;
    if (provider) patch.provider = provider;
    if (!rec.mode && mode) patch.mode = mode;
    if (Object.keys(patch).length) ctx.store.updateSession(rt.sessionId, patch);
    // Stolos owns the run's permission mode; keep the displayed config aligned with the stored mode.
    const modeOption = rt.configOptions.find((o) => o.id === "mode");
    const savedMode = rec.mode || patch.mode;
    if (modeOption && savedMode) modeOption.currentValue = savedMode;
  }
  if (emit) ctx.emit(rt.sessionId, "config", { configOptions: rt.configOptions });
}

export function handleConnExit(
  ctx: RuntimeCtx,
  rt: Runtime,
  conn: AcpConn,
  code: number | null,
  signal: NodeJS.Signals | null,
): void {
  if (rt.conn !== conn) return;
  rt.conn = null;
  cancelPendingSteers(rt);
  // Fail any pending permission waiters
  for (const requestId of [...rt.permissions.keys()]) {
    settlePermission(ctx, rt, requestId, { cancelled: true, optionId: null });
  }
  ctx.finishBrokenTurn(rt, "connection_lost", "error");
  const detail = code === 0 || signal === "SIGTERM" ? "" : ` (code ${code}${signal ? ", " + signal : ""})`;
  ctx.emit(rt.sessionId, "notice", { text: "fx engine disconnected" + detail, tone: "warn" });
}
