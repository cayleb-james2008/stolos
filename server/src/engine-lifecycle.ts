import { closeOfflineSession as closeOffline, type EngineEmit } from "./engine-recovery.ts";
import { cancelPendingSteers, clearCancel, clearIdle } from "./engine-runtime.ts";
import { finishFsWriteTool } from "./engine-writes.ts";
import type { Store } from "./store.ts";
import type { Runtime } from "./engine-types.ts";

export type LifecycleCtx = {
  store: Store;
  runtimes: Map<string, Runtime>;
  closingSessions: Set<string>;
  fxPath: string;
  isDisposed: () => boolean;
  setDisposed: () => void;
  emit: EngineEmit;
  cancel: (sessionId: string) => { ok: boolean };
  finishBrokenTurn: (rt: Runtime, stopReason: string, status: "idle" | "error") => void;
};

async function closeOfflineSession(ctx: LifecycleCtx, rec: Parameters<typeof closeOffline>[2]): Promise<void> {
  if (ctx.isDisposed()) return;
  await closeOffline(ctx.fxPath, ctx.store, rec);
}

export async function closeRuntime(
  ctx: LifecycleCtx,
  sessionId: string,
  opts: { destroy?: boolean; onlyIfIdle?: boolean } = {},
): Promise<void> {
  try {
    await closeRuntimeInner(ctx, sessionId, opts);
  } finally {
    if (opts.destroy) ctx.closingSessions.delete(sessionId);
  }
}

async function closeRuntimeInner(
  ctx: LifecycleCtx,
  sessionId: string,
  opts: { destroy?: boolean; onlyIfIdle?: boolean } = {},
): Promise<void> {
  const rec = ctx.store.getSession(sessionId);
  const rt = ctx.runtimes.get(sessionId);
  if (!rt) {
    if (opts.destroy && rec) {
      ctx.closingSessions.add(sessionId);
      await closeOfflineSession(ctx, rec);
    }
    return;
  }
  if (opts.onlyIfIdle && ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0 || rt.connecting || rt.creating)) {
    return;
  }
  if (opts.destroy) ctx.closingSessions.add(sessionId);
  rt.closing = true;
  cancelPendingSteers(rt);
  clearIdle(rt);
  clearCancel(rt);
  if (rt.connecting) {
    const pendingConn = rt.conn;
    rt.conn = null;
    try {
      pendingConn?.close();
    } catch {
      // ignore
    }
    try {
      await rt.connecting;
    } catch {
      // the aborted handshake rejects
    }
  }
  if (rt.turn && !rt.turn.done) {
    try {
      ctx.cancel(sessionId);
    } catch {
      // ignore
    }
  }
  for (const [requestId, w] of rt.permissions) {
    try {
      if (w.fsWrite) {
        rt.conn?.respondError(w.rpcId, -32003, "Write cancelled");
        finishFsWriteTool(ctx, rt, w, "failed", "Write cancelled");
      } else rt.conn?.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
    } catch {
      // ignore
    }
    rt.permissions.delete(requestId);
    ctx.emit(sessionId, "permission.resolved", { requestId, optionId: null, cancelled: true });
  }
  let closedOnWire = false;
  if (rt.conn && !rt.conn.exited) {
    if (opts.destroy) {
      closedOnWire = true;
      try {
        await Promise.race([
          rt.conn.request("session/close", { sessionId: rt.fxSessionId }, 5_000),
          new Promise((resolve) => setTimeout(resolve, 800)),
        ]);
      } catch {
        // ignore
      }
    }
    ctx.finishBrokenTurn(rt, "connection_lost", "idle");
    const conn = rt.conn;
    rt.conn = null;
    try {
      conn.close();
    } catch {
      // ignore
    }
  } else {
    ctx.finishBrokenTurn(rt, "connection_lost", "idle");
    rt.conn = null;
  }
  clearIdle(rt);
  ctx.runtimes.delete(sessionId);
  if (opts.destroy && !closedOnWire && rec) await closeOfflineSession(ctx, rec);
}

export function dispose(ctx: LifecycleCtx): void {
  ctx.setDisposed();
  const pendingCreates: string[] = [];
  for (const [, rt] of ctx.runtimes) {
    if (rt.creating) pendingCreates.push(rt.sessionId);
    rt.closing = true;
    cancelPendingSteers(rt);
    clearIdle(rt);
    clearCancel(rt);
    rt.detaching = true;
    for (const [, w] of rt.permissions) {
      try {
        if (w.fsWrite) rt.conn?.respondError(w.rpcId, -32003, "Write cancelled");
        else rt.conn?.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      } catch {
        // ignore
      }
    }
    const conn = rt.conn;
    rt.conn = null;
    try {
      conn?.close();
    } catch {
      // ignore
    }
  }
  for (const id of pendingCreates) ctx.store.removeSession(id);
  ctx.runtimes.clear();
  ctx.closingSessions.clear();
  ctx.store.saveNow();
}
