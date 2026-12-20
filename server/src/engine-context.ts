import type { PermissionWaiter } from "./tools.ts";
import type { Store } from "./store.ts";
import type { SessionRec } from "./types.ts";
import type { Runtime, TurnRuntime } from "./engine-types.ts";
import type { EngineEmit } from "./engine-recovery.ts";
import { systemPromptFor } from "./engine-fx.ts";
import {
  applyConfig as applyConfigOp,
  armCancelGrace as armCancelGraceOp,
  clearCancel,
  clearIdle,
  failOpenTools as failOpenToolsOp,
  handleConnExit,
  resolvePendingPermissions as resolvePendingPermissionsOp,
  scheduleIdle as scheduleIdleOp,
  type RuntimeCtx,
} from "./engine-runtime.ts";
import { finishFsWriteTool as finishFsWriteToolOp } from "./engine-writes.ts";
import { spawnRuntime as spawnRuntimeOp, type ConnectionCtx } from "./engine-connection.ts";
import { finishBrokenTurn as finishBrokenTurnOp, finishTurn as finishTurnOp, type TurnCtx } from "./engine-turn.ts";
import type { SessionCtx } from "./engine-sessions.ts";
import type { OperationsCtx } from "./engine-operations.ts";
import type { PermissionCtx } from "./engine-permissions.ts";
import type { LifecycleCtx } from "./engine-lifecycle.ts";

export type EngineHost = {
  store: Store;
  fxPath: string;
  idleMs: number;
  cancelGraceMs: number;
  steerTimeoutMs: number;
  runtimes: Map<string, Runtime>;
  closingSessions: Set<string>;
  isDisposed: () => boolean;
  setDisposed: () => void;
  tick: () => number;
  emit: EngineEmit;
  runtimeFor: (rec: SessionRec) => Runtime;
  ensureRuntime: (sessionId: string) => Promise<Runtime>;
  spawnRuntime: (rt: Runtime, resume: boolean) => Promise<void>;
  finishBrokenTurn: (rt: Runtime, stopReason: string, status: SessionRec["status"]) => void;
  finishTurn: (rt: Runtime, turn: TurnRuntime, result: any, err: Error | null) => void;
  applyConfig: (rt: Runtime, res: any, emit: boolean) => void;
  finishFsWriteTool: (rt: Runtime, w: PermissionWaiter, status: "completed" | "failed", text: string) => void;
  performFsWrite: (
    rt: Runtime,
    project: { path: string },
    abs: string,
    content: string,
    toolCallId?: string | null,
    snapshotKey?: string | null,
  ) => void;
  cancel: (sessionId: string) => { ok: boolean };
  onNotification: (rt: Runtime, method: string, params: any) => void;
  onToolUpdate: (rt: Runtime, u: any, isFirst: boolean) => void;
  onRequest: (rt: Runtime, method: string, params: any, rpcId: number) => void;
  onConnExit: (rt: Runtime, conn: any, code: number | null, signal: NodeJS.Signals | null) => void;
};

export function makeRuntimeCtx(host: EngineHost): RuntimeCtx {
  return {
    store: host.store,
    isDisposed: host.isDisposed,
    idleMs: host.idleMs,
    cancelGraceMs: host.cancelGraceMs,
    emit: host.emit,
    isCurrentRuntime: (rt) => host.runtimes.get(rt.sessionId) === rt,
    finishBrokenTurn: (rt, stopReason, status) => host.finishBrokenTurn(rt, stopReason, status),
  };
}

export function makeTurnCtx(host: EngineHost): TurnCtx {
  const rtCtx = makeRuntimeCtx(host);
  return {
    store: host.store,
    isDisposed: host.isDisposed,
    tick: host.tick,
    emit: host.emit,
    clearCancel: (rt) => clearCancel(rt),
    resolvePendingPermissions: (rt) => resolvePendingPermissionsOp({ emit: host.emit }, rt),
    failOpenTools: (rt, reason) => failOpenToolsOp({ emit: host.emit }, rt, reason),
    scheduleIdle: (rt) => scheduleIdleOp(rtCtx, rt),
  };
}

export function makeConnectionCtx(host: EngineHost): ConnectionCtx {
  return {
    store: host.store,
    fxPath: host.fxPath,
    isDisposed: host.isDisposed,
    closingSessions: host.closingSessions,
    scheduleIdle: (rt) => scheduleIdleOp(makeRuntimeCtx(host), rt),
    systemPromptFor,
    applyConfig: host.applyConfig,
    onNotification: host.onNotification,
    onRequest: host.onRequest,
    onConnExit: host.onConnExit,
    emit: host.emit,
  };
}

export function makeSessionCtx(host: EngineHost): SessionCtx {
  return {
    store: host.store,
    closingSessions: host.closingSessions,
    tick: host.tick,
    runtimeFor: host.runtimeFor,
    dropRuntime: (sessionId) => { host.runtimes.delete(sessionId); },
    spawnRuntime: host.spawnRuntime,
    scheduleIdle: (rt) => scheduleIdleOp(makeRuntimeCtx(host), rt),
    isDisposed: host.isDisposed,
    emit: host.emit,
  };
}

export function makeOperationsCtx(host: EngineHost): OperationsCtx {
  return {
    store: host.store,
    emit: host.emit,
    isDisposed: host.isDisposed,
    tick: host.tick,
    ensureRuntime: host.ensureRuntime,
    getRuntime: (sessionId) => host.runtimes.get(sessionId),
    steerTimeoutMs: host.steerTimeoutMs,
    clearIdle: (rt) => clearIdle(rt),
    clearCancel: (rt) => clearCancel(rt),
    scheduleIdle: (rt) => scheduleIdleOp(makeRuntimeCtx(host), rt),
    applyConfig: host.applyConfig,
    finishTurn: host.finishTurn,
    finishFsWriteTool: host.finishFsWriteTool,
    armCancelGrace: (rt) => armCancelGraceOp(makeRuntimeCtx(host), rt),
  };
}

export function makePermissionCtx(host: EngineHost): PermissionCtx {
  return {
    store: host.store,
    emit: host.emit,
    getRuntime: (sessionId) => host.runtimes.get(sessionId),
    performFsWrite: host.performFsWrite,
    finishFsWriteTool: host.finishFsWriteTool,
  };
}

export function makeLifecycleCtx(host: EngineHost): LifecycleCtx {
  return {
    store: host.store,
    runtimes: host.runtimes,
    closingSessions: host.closingSessions,
    fxPath: host.fxPath,
    isDisposed: host.isDisposed,
    setDisposed: host.setDisposed,
    emit: host.emit,
    cancel: host.cancel,
    finishBrokenTurn: (rt, stopReason, status) => host.finishBrokenTurn(rt, stopReason, status),
  };
}

export function makeBrokenTurn(host: EngineHost, rt: Runtime, stopReason: string, status: SessionRec["status"]): void {
  void finishBrokenTurnOp(makeTurnCtx(host), rt, stopReason, status).catch(() => {});
}

export function makeFinishTurn(
  host: EngineHost,
  rt: Runtime,
  turn: TurnRuntime,
  result: any,
  err: Error | null,
): void {
  void finishTurnOp(makeTurnCtx(host), rt, turn, result, err).catch(() => {});
}

export function makeApplyConfig(host: EngineHost, rt: Runtime, res: any, emit: boolean): void {
  applyConfigOp(makeRuntimeCtx(host), rt, res, emit);
}

export function makeFinishFsWriteTool(
  host: EngineHost,
  rt: Runtime,
  w: PermissionWaiter,
  status: "completed" | "failed",
  text: string,
): void {
  finishFsWriteToolOp({ emit: host.emit }, rt, w, status, text);
}

export function makeOnConnExit(
  host: EngineHost,
  rt: Runtime,
  conn: any,
  code: number | null,
  signal: NodeJS.Signals | null,
): void {
  handleConnExit(makeRuntimeCtx(host), rt, conn, code, signal);
}

export function makeSpawnRuntime(host: EngineHost, rt: Runtime, resume: boolean): Promise<void> {
  return spawnRuntimeOp(makeConnectionCtx(host), rt, resume);
}
