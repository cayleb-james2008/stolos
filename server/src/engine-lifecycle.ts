import { closeOfflineSession as closeOffline } from "./engine-recovery.ts";
import { cancelPendingSteers, clearCancel, clearIdle } from "./engine-runtime.ts";
import { settlePermission } from "./engine-permissions.ts";
import type { LifecycleCtx } from "./engine-types.ts";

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
  const permissionConn = rt.conn;
  for (const requestId of [...rt.permissions.keys()]) {
    settlePermission(ctx, rt, requestId, {
      conn: permissionConn,
      cancelled: true,
      optionId: null,
      fsFailedText: "Write cancelled",
      onLive: (liveConn, w) => {
        if (w.fsWrite) liveConn.respondError(w.rpcId, -32003, "Write cancelled");
        else liveConn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      },
    });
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

export async function dispose(ctx: LifecycleCtx): Promise<void> {
  ctx.setDisposed();
  const pendingCreates: string[] = [];
  const closing: Promise<void>[] = [];
  for (const [, rt] of ctx.runtimes) {
    if (rt.creating) pendingCreates.push(rt.sessionId);
    rt.closing = true;
    cancelPendingSteers(rt);
    clearIdle(rt);
    clearCancel(rt);
    rt.detaching = true;
    const permissionConn = rt.conn;
    for (const requestId of [...rt.permissions.keys()]) {
      settlePermission(ctx, rt, requestId, {
        conn: permissionConn,
        cancelled: true,
        optionId: null,
        onLive: (liveConn, w) => {
          if (w.fsWrite) liveConn.respondError(w.rpcId, -32003, "Write cancelled");
          else liveConn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
        },
      });
    }
    const conn = rt.conn;
    rt.conn = null;
    try {
      if (conn) closing.push(conn.close());
    } catch {
      // ignore
    }
  }
  for (const id of pendingCreates) ctx.store.removeSession(id);
  ctx.runtimes.clear();
  ctx.closingSessions.clear();
  ctx.store.saveNow();
  await Promise.allSettled(closing);
}
