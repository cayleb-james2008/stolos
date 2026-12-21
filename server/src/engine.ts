import type { ConfigOption, SessionRec } from "./types.ts";
import type { Store } from "./store.ts";
import { APP_VERSION } from "./version.ts";
import { isFxReady, probeFxVersion, resolveFxPath } from "./engine-fx.ts";
import type { EngineHost, Runtime, TurnRuntime } from "./engine-types.ts";
import { EngineEvents } from "./engine-events.ts";
import { engineState } from "./engine-state.ts";
import { recoverInterrupted } from "./engine-recovery.ts";
import { newRuntime } from "./engine-runtime.ts";
import { performFsWrite as performFsWriteFile, restoreSnapshot as restoreSnapshotOp } from "./engine-writes.ts";
import { undoTurn as undoTurnOp } from "./engine-undo.ts";
import type { TurnUndoResult } from "./types.ts";
import { handleToolUpdate } from "./engine-tool-update.ts";
import { handleNotification } from "./engine-notifications.ts";
import { handleRequest } from "./engine-request.ts";
import {
  attachSession as attachSessionOp,
  createSession as createSessionOp,
  ensureRuntime as ensureRuntimeOp,
} from "./engine-sessions.ts";
import {
  cancel as cancelOp,
  compact as compactOp,
  prompt as promptOp,
  recordLesson as recordLessonOp,
  rename as renameOp,
  retro as retroOp,
  setConfig as setConfigOp,
  startAutonomyTurn as startAutonomyTurnOp,
  steer as steerOp,
} from "./engine-operations.ts";
import { resolvePermission as resolvePermissionOp } from "./engine-permissions.ts";
import { checkInfo as checkInfoOp, runCheck as runCheckOp, type CheckRunResult } from "./engine-check.ts";
import type { CheckInfo } from "./check-run.ts";
import { closeRuntime as closeRuntimeOp, dispose as disposeOp } from "./engine-lifecycle.ts";
import {
  makeApplyConfig,
  makeBrokenTurn,
  makeFinishFsWriteTool,
  makeFinishTurn,
  makeLifecycleCtx,
  makeOnConnExit,
  makeOperationsCtx,
  makePermissionCtx,
  makeSessionCtx,
  makeSpawnRuntime,
} from "./engine-context.ts";

export { extractExitCode, extractPassed } from "./tools.ts";
export { APP_VERSION, resolveFxPath };

export class Engine extends EngineEvents {
  readonly fxPath: string;
  private runtimes = new Map<string, Runtime>();
  private closingSessions = new Set<string>();
  private gateQueues = new Map<string, Promise<void>>();
  private checkRuns = new Set<string>();
  private lastTick = 0;
  readonly idleMs: number;
  readonly cancelGraceMs: number;
  readonly steerTimeoutMs: number;
  fxVersion: string | null;
  private ctxHost: EngineHost;
  private onSessionEnd?: (sessionId: string) => void;

  constructor(opts: {
    store: Store;
    fxPath?: string;
    idleMs?: number;
    cancelGraceMs?: number;
    steerTimeoutMs?: number;
    onSessionEnd?: (sessionId: string) => void;
  }) {
    super(opts.store);
    this.onSessionEnd = opts.onSessionEnd;
    this.fxPath = opts.fxPath || resolveFxPath();
    this.fxVersion = process.env.FLEET_IDE_FX_VERSION || null;
    const envIdle = Number(process.env.FLEET_IDE_IDLE_MS);
    this.idleMs =
      opts.idleMs !== undefined
        ? Math.max(0, opts.idleMs)
        : process.env.FLEET_IDE_IDLE_MS !== undefined && Number.isFinite(envIdle) && envIdle >= 0
          ? envIdle
          : 15 * 60_000;
    const envGrace = Number(process.env.FLEET_IDE_CANCEL_GRACE_MS);
    this.cancelGraceMs =
      opts.cancelGraceMs !== undefined
        ? Math.max(0, opts.cancelGraceMs)
        : process.env.FLEET_IDE_CANCEL_GRACE_MS !== undefined && Number.isFinite(envGrace) && envGrace >= 0
          ? envGrace
          : 15_000;
    const envSteer = Number(process.env.FLEET_IDE_STEER_TIMEOUT_MS);
    this.steerTimeoutMs =
      opts.steerTimeoutMs !== undefined
        ? Math.max(1, opts.steerTimeoutMs)
        : process.env.FLEET_IDE_STEER_TIMEOUT_MS !== undefined && Number.isFinite(envSteer) && envSteer > 0
          ? envSteer
          : 15_000;
    this.ctxHost = {
      store: this.store,
      fxPath: this.fxPath,
      idleMs: this.idleMs,
      cancelGraceMs: this.cancelGraceMs,
      steerTimeoutMs: this.steerTimeoutMs,
      runtimes: this.runtimes,
      closingSessions: this.closingSessions,
      gateQueues: this.gateQueues,
      isDisposed: () => this.disposed,
      setDisposed: () => { this.disposed = true; },
      tick: () => this.tick(),
      emit: (sessionId, type, data) => this.emit(sessionId, type, data),
      eventsFor: (sessionId) => this.eventsFor(sessionId),
      runtimeFor: (rec) => this.runtimeFor(rec),
      ensureRuntime: (sessionId) => this.ensureRuntime(sessionId),
      spawnRuntime: (rt, resume) => makeSpawnRuntime(this.ctxHost, rt, resume),
      finishBrokenTurn: (rt, stopReason, status) => makeBrokenTurn(this.ctxHost, rt, stopReason, status),
      finishTurn: (rt, turn, res, err) => makeFinishTurn(this.ctxHost, rt, turn, res, err),
      startAutonomyTurn: (sessionId, text, meta) => this.startAutonomyTurn(sessionId, text, meta),
      applyConfig: (rt, res, emit) => makeApplyConfig(this.ctxHost, rt, res, emit),
      finishFsWriteTool: (rt, w, status, text) => makeFinishFsWriteTool(this.ctxHost, rt, w, status, text),
      performFsWrite: (rt, project, abs, content, toolCallId, snapshotKey) =>
        this.performFsWrite(rt, project, abs, content, toolCallId, snapshotKey),
      cancel: (sessionId) => this.cancel(sessionId),
      onNotification: (rt, method, params) => this.onNotification(rt, method, params),
      onToolUpdate: (rt, u, isFirst) => this.onToolUpdate(rt, u, isFirst),
      onRequest: (rt, method, params, rpcId) => this.onRequest(rt, method, params, rpcId),
      onConnExit: (rt, conn, code, signal) => makeOnConnExit(this.ctxHost, rt, conn, code, signal),
    };
    this.seq = this.store.maxEventSeq();
    recoverInterrupted(this.store, (sessionId, type, data) => this.emit(sessionId, type, data));
    if (!this.fxVersion) probeFxVersion(this.fxPath, (v) => { this.fxVersion = v; });
  }

  private tick(): number {
    this.lastTick = Math.max(Date.now(), this.lastTick + 1);
    return this.lastTick;
  }

  /** True when the configured fx binary exists and is executable (login state is fx's own). */
  fxReady(): boolean {
    return isFxReady(this.fxPath);
  }

  getState() {
    return engineState({ store: this.store, fxPath: this.fxPath, fxVersion: this.fxVersion, fxReady: () => this.fxReady() });
  }

  private runtimeFor(rec: SessionRec): Runtime {
    let rt = this.runtimes.get(rec.id);
    if (!rt) {
      rt = newRuntime(rec);
      this.runtimes.set(rec.id, rt);
    }
    return rt;
  }

  private performFsWrite(
    rt: Runtime,
    project: { path: string },
    abs: string,
    content: string,
    toolCallId?: string | null,
    snapshotKey?: string | null,
  ): void {
    performFsWriteFile(
      { store: this.store, isDisposed: () => this.disposed, tick: () => this.tick(), emit: (sessionId, type, data) => this.emit(sessionId, type, data) },
      rt,
      project,
      abs,
      content,
      toolCallId,
      snapshotKey,
    );
  }

  private onNotification(rt: Runtime, method: string, params: any): void {
    handleNotification(
      {
        store: this.store,
        emit: this.ctxHost.emit,
        onToolUpdate: (r, u, isFirst) => this.onToolUpdate(r, u, isFirst),
        applyConfig: (r, res, emit) => makeApplyConfig(this.ctxHost, r, res, emit),
      },
      rt,
      method,
      params,
    );
  }

  private onToolUpdate(rt: Runtime, u: any, isFirst: boolean): void {
    handleToolUpdate(
      {
        store: this.store,
        tick: () => this.tick(),
        emit: this.ctxHost.emit,
      },
      rt,
      u,
      isFirst,
    );
  }

  private onRequest(rt: Runtime, method: string, params: any, rpcId: number): void {
    handleRequest(
      {
        store: this.store,
        emit: this.ctxHost.emit,
        tick: () => this.tick(),
        performFsWrite: (r, p, abs, content, toolCallId, snapshotKey) =>
          this.performFsWrite(r, p, abs, content, toolCallId, snapshotKey),
      },
      rt,
      method,
      params,
      rpcId,
    );
  }

  async createSession(projectId: string): Promise<{ session: SessionRec; configOptions: ConfigOption[] }> {
    return createSessionOp(makeSessionCtx(this.ctxHost), projectId);
  }

  private async ensureRuntime(sessionId: string): Promise<Runtime> {
    return ensureRuntimeOp(makeSessionCtx(this.ctxHost), sessionId);
  }

  /** Attach (resume) an existing stored session to a fresh fx process. Used when reopening after a restart. */
  async attachSession(sessionId: string): Promise<{ ok: boolean; configOptions?: ConfigOption[] }> {
    return attachSessionOp(makeSessionCtx(this.ctxHost), sessionId);
  }

  async restoreSnapshot(sessionId: string, snapshotId: string): Promise<{ ok: boolean; path: string }> {
    return restoreSnapshotOp(
      {
        store: this.store,
        emit: this.ctxHost.emit,
        isRuntimeBusy: (id) => {
          const rt = this.runtimes.get(id);
          return !!rt && ((rt.turn && !rt.turn.done) || rt.busy > 0 || !!rt.connecting);
        },
      },
      sessionId,
      snapshotId,
    );
  }

  async undoTurn(sessionId: string, turnId: string): Promise<TurnUndoResult> {
    return undoTurnOp(
      {
        store: this.store,
        emit: this.ctxHost.emit,
        eventsFor: (id) => this.eventsFor(id),
        isRuntimeBusy: (id) => {
          const rt = this.runtimes.get(id);
          return !!rt && ((rt.turn && !rt.turn.done) || rt.busy > 0 || !!rt.connecting || rt.promptInFlight);
        },
        tick: () => this.tick(),
      },
      sessionId,
      turnId,
    );
  }

  async prompt(sessionId: string, text: string, rawImages: unknown = []): Promise<{ turnId: string }> {
    return promptOp(makeOperationsCtx(this.ctxHost), sessionId, text, rawImages);
  }

  async steer(sessionId: string, text: string): Promise<{ ok: boolean }> {
    return steerOp(makeOperationsCtx(this.ctxHost), sessionId, text);
  }

  async startAutonomyTurn(sessionId: string, text: string, meta: Parameters<typeof startAutonomyTurnOp>[3]): Promise<{ turnId: string } | null> {
    return startAutonomyTurnOp(makeOperationsCtx(this.ctxHost), sessionId, text, meta);
  }

  cancel(sessionId: string): { ok: boolean } {
    return cancelOp(makeOperationsCtx(this.ctxHost), sessionId);
  }

  async resolvePermission(sessionId: string, requestId: string, optionId: string | null, opts: { grantReversible?: boolean } = {}): Promise<{ ok: boolean }> {
    return resolvePermissionOp(makePermissionCtx(this.ctxHost), sessionId, requestId, optionId, opts);
  }

  async setConfig(sessionId: string, configId: string, value: string): Promise<ConfigOption[]> {
    return setConfigOp(makeOperationsCtx(this.ctxHost), sessionId, configId, value);
  }

  async compact(sessionId: string): Promise<{ ok: boolean; usage?: unknown }> {
    return compactOp(makeOperationsCtx(this.ctxHost), sessionId);
  }

  checkInfo(sessionId: string, turnId?: string): CheckInfo {
    return checkInfoOp(
      { store: this.store, emit: this.ctxHost.emit, tick: () => this.tick(), eventsFor: (id) => this.eventsFor(id), isDisposed: () => this.disposed },
      sessionId,
      turnId,
    );
  }

  async runCheck(sessionId: string, turnId?: string, command?: string): Promise<CheckRunResult> {
    if (this.disposed) throw Object.assign(new Error("Engine is shutting down"), { status: 503 });
    const rt = this.runtimes.get(sessionId);
    if (rt && ((rt.turn && !rt.turn.done) || rt.busy > 0 || rt.promptInFlight)) {
      throw Object.assign(new Error("Cannot run a check while the run is busy"), { status: 409 });
    }
    if (this.checkRuns.has(sessionId)) throw Object.assign(new Error("A check is already running for this run"), { status: 409 });
    this.checkRuns.add(sessionId);
    try {
      return await runCheckOp(
        { store: this.store, emit: this.ctxHost.emit, tick: () => this.tick(), eventsFor: (id) => this.eventsFor(id), isDisposed: () => this.disposed },
        sessionId,
        turnId,
        command,
      );
    } finally {
      this.checkRuns.delete(sessionId);
    }
  }

  async rename(sessionId: string, title: string): Promise<{ ok: boolean; title: string }> {
    return renameOp(makeOperationsCtx(this.ctxHost), sessionId, title);
  }

  async recordLesson(note: string): Promise<{ ok: boolean; output: string }> {
    return recordLessonOp(note);
  }

  async retro(sessionId: string, note: string): Promise<{ ok: boolean; output: string }> {
    return retroOp(makeOperationsCtx(this.ctxHost), sessionId, note);
  }

  async closeRuntime(sessionId: string, opts: { destroy?: boolean; onlyIfIdle?: boolean } = {}): Promise<void> {
    const hadRuntime = this.runtimes.has(sessionId);
    await closeRuntimeOp(makeLifecycleCtx(this.ctxHost), sessionId, opts);
    const closed = hadRuntime && !this.runtimes.has(sessionId);
    if (this.onSessionEnd && (closed || opts.destroy)) {
      try {
        this.onSessionEnd(sessionId);
      } catch {
        // automatic lesson capture must never break closing a session
      }
    }
  }

  async dispose(): Promise<void> {
    const ids = [...this.runtimes.keys()];
    await disposeOp(makeLifecycleCtx(this.ctxHost));
    if (this.onSessionEnd) {
      for (const id of ids) {
        try {
          this.onSessionEnd(id);
        } catch {
          // automatic lesson capture must never break shutdown
        }
      }
    }
  }
}
