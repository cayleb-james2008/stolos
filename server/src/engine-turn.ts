import path from "node:path";
import { evaluateReceiptAsync, formatReceipt } from "./gate.ts";
import type { Store } from "./store.ts";
import type { GateResult, SessionRec } from "./types.ts";
import type { Runtime, TurnRuntime } from "./engine-types.ts";
import { cancelPendingSteers } from "./engine-runtime.ts";
import type { EngineEmit } from "./engine-recovery.ts";

export type TurnCtx = {
  store: Store;
  isDisposed: () => boolean;
  tick: () => number;
  emit: EngineEmit;
  clearCancel: (rt: Runtime) => void;
  resolvePendingPermissions: (rt: Runtime) => void;
  failOpenTools: (rt: Runtime, reason: string) => void;
  scheduleIdle: (rt: Runtime) => void;
};

/** Finish an in-flight turn after the connection is gone, with the receipt seen so far. */
export async function finishBrokenTurn(ctx: TurnCtx, rt: Runtime, stopReason: string, status: SessionRec["status"]): Promise<void> {
  if (ctx.isDisposed() || !rt.turn || rt.turn.done) return;
  ctx.clearCancel(rt);
  cancelPendingSteers(rt);
  if (!ctx.store.getSession(rt.sessionId)) {
    rt.turn.done = true;
    rt.turn = null;
    rt.permissions.clear();
    return;
  }
  const turn = rt.turn;
  turn.done = true;
  rt.turn = null;
  ctx.resolvePendingPermissions(rt);
  ctx.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The engine disconnected before this step finished.");
  const rec = ctx.store.updateSession(rt.sessionId, { status, updatedAt: Date.now(), lastStopReason: stopReason });
  ctx.emit(rt.sessionId, "turn.ended", { turnId: turn.id, stopReason, usage: null });
  const endedAt = ctx.tick();
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks);
  const g = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
  if (ctx.isDisposed()) return;
  g.checks = turn.checks;
  g.edits = turn.edits;
  ctx.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
  if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
  try {
    ctx.store.compactSessionLog(rt.sessionId);
  } catch {
    // compaction is maintenance; never break a finished turn
  }
}

export async function finishTurn(ctx: TurnCtx, rt: Runtime, turn: TurnRuntime, result: any, err: Error | null): Promise<void> {
  if (ctx.isDisposed() || turn.done) return;
  ctx.clearCancel(rt);
  cancelPendingSteers(rt);
  turn.done = true;
  const endedAt = ctx.tick();
  const stopReason = String(result?.stopReason || (err ? "error" : "unknown"));
  const usage = result?.usage || null;
  const rec = ctx.store.updateSession(rt.sessionId, {
    status: err ? "error" : "idle",
    updatedAt: Date.now(),
    lastStopReason: stopReason,
  });
  rt.turn = null;
  ctx.resolvePendingPermissions(rt);
  ctx.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The turn ended before this step finished.");
  ctx.emit(rt.sessionId, "turn.ended", {
    turnId: turn.id,
    stopReason,
    usage,
    error: err ? String(err.message || err) : undefined,
  });
  const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks);
  const g: GateResult = await evaluateReceiptAsync(receipt, { dir: path.join(ctx.store.dir, "gate-tmp") });
  if (ctx.isDisposed()) return;
  g.checks = turn.checks;
  g.edits = turn.edits;
  ctx.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
  if (rec) ctx.emit(rt.sessionId, "session.updated", { session: rec });
  try {
    ctx.store.compactSessionLog(rt.sessionId);
  } catch {
    // compaction is maintenance; never break a finished turn
  }
  ctx.scheduleIdle(rt);
}
