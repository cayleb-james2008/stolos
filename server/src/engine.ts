import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { AcpConn } from "./acp.ts";
import { coreInfo } from "./gate.ts";
import { listSkills, addLesson } from "./fleet.ts";
import { METHOD_STEPS } from "./method.ts";
import { isSecretWriteBlocked, oneLine, resolveWithin, uid } from "./util.ts";
import { isSecretWorkspacePath, normalizePromptImages, permissionDecision, sanitizeCaps } from "./tools.ts";
import type { PermissionWaiter } from "./tools.ts";
import type {
  ConfigOption,
  FleetEvent,
  PermissionOption,
  PromptImage,
  SessionRec,
  ToolState,
} from "./types.ts";
import { compactEvents, type Store } from "./store.ts";
import { failOpenTool, isOpenToolStatus } from "./tool-recovery.ts";
import { APP_VERSION } from "./version.ts";
import { isFxReady, probeFxVersion, resolveFxPath, systemPromptFor } from "./engine-fx.ts";
import type { Runtime, TurnRuntime } from "./engine-types.ts";
import { closeOfflineSession, recoverInterrupted } from "./engine-recovery.ts";
import { performFsWrite as performFsWriteFile, recordSnapshot as recordSnapshotFile } from "./engine-writes.ts";
import { handleToolUpdate } from "./engine-tool-update.ts";
import { handleNotification } from "./engine-notifications.ts";
import { handleRequest } from "./engine-request.ts";
import { spawnRuntime, type ConnectionCtx } from "./engine-connection.ts";
import { finishBrokenTurn, finishTurn, type TurnCtx } from "./engine-turn.ts";

export { extractExitCode, extractPassed } from "./tools.ts";
export { APP_VERSION, resolveFxPath };

export class Engine {
  readonly store: Store;
  readonly fxPath: string;
  private runtimes = new Map<string, Runtime>();
  private closingSessions = new Set<string>();
  private subs = new Set<(ev: FleetEvent) => void>();
  private seq = 0;
  private lastTick = 0;
  private disposed = false;
  readonly idleMs: number;
  readonly cancelGraceMs: number;
  fxVersion: string | null;

  constructor(opts: { store: Store; fxPath?: string; idleMs?: number; cancelGraceMs?: number }) {
    this.store = opts.store;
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
    this.seq = this.store.maxEventSeq();
    recoverInterrupted(this.store, (sessionId, type, data) => this.emit(sessionId, type, data));
    if (!this.fxVersion) probeFxVersion(this.fxPath, (v) => { this.fxVersion = v; });
  }


  /** A daemon restart loses in-memory turn and permission waiters; close them cleanly in the event log. */

  private tick(): number {
    this.lastTick = Math.max(Date.now(), this.lastTick + 1);
    return this.lastTick;
  }

  subscribe(fn: (ev: FleetEvent) => void): () => void {
    this.subs.add(fn);
    return () => this.subs.delete(fn);
  }

  emit(sessionId: string | undefined, type: string, data: Record<string, unknown>): FleetEvent {
    // Snapshot the payload so later store mutations cannot rewrite an event already emitted or logged.
    const ev: FleetEvent = { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
    if (this.disposed) return ev;
    // Late async callbacks must not recreate a log or emit events for a removed run.
    if (sessionId && !this.store.getSession(sessionId)) return ev;
    if (sessionId) this.store.appendEvent(ev);
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // subscriber errors must not break the engine
      }
    }
    return ev;
  }

  /** Send an event to live subscribers without persisting it (used after a run or workspace is removed). */
  broadcast(type: string, data: Record<string, unknown>, sessionId?: string): FleetEvent {
    const ev: FleetEvent = { seq: ++this.seq, at: Date.now(), sessionId, type, data: structuredClone(data) };
    if (this.disposed) return ev;
    for (const fn of this.subs) {
      try {
        fn(ev);
      } catch {
        // subscriber errors must not break the engine
      }
    }
    return ev;
  }

  eventsFor(sessionId: string): FleetEvent[] {
    return compactEvents(this.store.readEvents(sessionId));
  }


  /** True when the configured fx binary exists and is executable (login state is fx's own). */
  fxReady(): boolean {
    return isFxReady(this.fxPath);
  }

  getState() {
    return {
      app: { name: "fleet-ide", version: APP_VERSION },
      projects: this.store.listProjects(),
      sessions: this.store.listSessions(),
      method: { steps: METHOD_STEPS },
      skills: listSkills(),
      core: coreInfo(),
      fx: { path: this.fxPath, version: this.fxVersion, ready: this.fxReady() },
      home: os.homedir(),
      dataDir: this.store.dir,
    };
  }

  /** True when the configured fx binary exists and is executable (login state is fx's own). */

  private runtimeFor(rec: SessionRec): Runtime {
    let rt = this.runtimes.get(rec.id);
    if (!rt) {
      rt = {
        sessionId: rec.id,
        conn: null,
        connecting: null,
        fxSessionId: rec.fxSessionId,
        capabilities: null,
        configOptions: [],
        commands: [],
        tools: new Map(),
        turn: null,
        permissions: new Map(),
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
        snapshotKeys: new Set(),
      };
      this.runtimes.set(rec.id, rt);
    }
    return rt;
  }

  private clearIdle(rt: Runtime): void {
    if (rt.idleTimer) {
      clearTimeout(rt.idleTimer);
      rt.idleTimer = null;
    }
  }

  private clearCancel(rt: Runtime): void {
    if (rt.cancelTimer) {
      clearTimeout(rt.cancelTimer);
      rt.cancelTimer = null;
    }
  }

  /** Mark tool steps that were still pending/in_progress when their turn stopped as failed. */
  private failOpenTools(rt: Runtime, reason: string): void {
    for (const [toolCallId, tool] of [...rt.tools]) {
      if (!isOpenToolStatus(tool.status)) continue;
      const failed = failOpenTool(tool, reason);
      rt.tools.set(toolCallId, failed);
      this.emit(rt.sessionId, "tool.update", { tool: failed });
    }
  }

  /** Answer any permission still waiting when a turn ends so no stale card blocks the runtime. */
  private resolvePendingPermissions(rt: Runtime): void {
    for (const [requestId, w] of rt.permissions) {
      try {
        if (rt.conn && !rt.conn.exited) {
          if (w.fsWrite) rt.conn.respondError(w.rpcId, -32003, "Turn ended before the request was answered");
          else rt.conn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
        }
      } catch {
        // ignore a closing connection
      }
      if (w.fsWrite) this.finishFsWriteTool(rt, w, "failed", "Turn ended before the write was answered");
      rt.permissions.delete(requestId);
      this.emit(rt.sessionId, "permission.resolved", { requestId, optionId: null, cancelled: true });
    }
  }

  /** Keep a cancelled turn from wedging forever if the engine ignores session/cancel. */
  private armCancelGrace(rt: Runtime): void {
    const turn = rt.turn;
    if (!turn || turn.done || this.cancelGraceMs <= 0) return;
    this.clearCancel(rt);
    const timer = setTimeout(() => {
      if (rt.cancelTimer === timer) rt.cancelTimer = null;
      if (this.disposed || rt.turn !== turn || turn.done) return;
      const conn = rt.conn;
      this.finishBrokenTurn(rt, "cancelled", "idle");
      if (conn) {
        if (rt.conn === conn) rt.conn = null;
        try {
          conn.close();
        } catch {
          // ignore
        }
      }
      this.emit(rt.sessionId, "notice", {
        text: "The engine did not stop in time; Fleet detached it. The next prompt resumes the run.",
        tone: "warn",
      });
      if (!this.disposed) this.scheduleIdle(rt);
    }, this.cancelGraceMs);
    timer.unref?.();
    rt.cancelTimer = timer;
  }

  /** Close an idle engine connection to free the fx child process; the next prompt resumes the session. */
  private scheduleIdle(rt: Runtime): void {
    this.clearIdle(rt);
    if (this.disposed || this.idleMs <= 0 || rt.closing) return;
    if ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0) return;
    const conn = rt.conn;
    if (!conn || conn.exited) return;
    const timer = setTimeout(() => {
      if (rt.idleTimer !== timer) return;
      rt.idleTimer = null;
      if (this.runtimes.get(rt.sessionId) !== rt || rt.conn !== conn || rt.closing) return;
      this.evictIdle(rt, conn);
    }, this.idleMs);
    timer.unref?.();
    rt.idleTimer = timer;
  }

  private evictIdle(rt: Runtime, conn: AcpConn): void {
    if (this.disposed || rt.closing || this.runtimes.get(rt.sessionId) !== rt || rt.conn !== conn) return;
    if ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0) {
      this.scheduleIdle(rt);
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

  private applyConfig(rt: Runtime, res: any, emit: boolean): void {
    if (this.disposed) return;
    const rec = this.store.getSession(rt.sessionId);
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
      if (mode) patch.mode = mode;
      if (Object.keys(patch).length) this.store.updateSession(rt.sessionId, patch);
    }
    if (emit) this.emit(rt.sessionId, "config", { configOptions: rt.configOptions });
  }

  private connCtx(): ConnectionCtx {
    return {
      store: this.store,
      fxPath: this.fxPath,
      isDisposed: () => this.disposed,
      closingSessions: this.closingSessions,
      scheduleIdle: (rt) => this.scheduleIdle(rt),
      systemPromptFor,
      applyConfig: (rt, res, emit) => this.applyConfig(rt, res, emit),
      onNotification: (rt, method, params) => this.onNotification(rt, method, params),
      onRequest: (rt, method, params, id) => this.onRequest(rt, method, params, id),
      onConnExit: (rt, conn, code, signal) => this.onConnExit(rt, conn, code, signal),
      emit: (sessionId, type, data) => this.emit(sessionId, type, data),
    };
  }

  private spawnRuntime(rt: Runtime, resume: boolean): Promise<void> {
    return spawnRuntime(this.connCtx(), rt, resume);
  }


  /** Finish an in-flight turn after the connection is gone, with the receipt seen so far. */
  private turnCtx(): TurnCtx {
    return {
      store: this.store,
      isDisposed: () => this.disposed,
      tick: () => this.tick(),
      emit: (sessionId, type, data) => this.emit(sessionId, type, data),
      clearCancel: (rt) => this.clearCancel(rt),
      resolvePendingPermissions: (rt) => this.resolvePendingPermissions(rt),
      failOpenTools: (rt, reason) => this.failOpenTools(rt, reason),
      scheduleIdle: (rt) => this.scheduleIdle(rt),
    };
  }

  private finishBrokenTurn(rt: Runtime, stopReason: string, status: SessionRec["status"]): void {
    finishBrokenTurn(this.turnCtx(), rt, stopReason, status);
  }

  private onConnExit(rt: Runtime, conn: AcpConn, code: number | null, signal: NodeJS.Signals | null): void {
    if (rt.conn !== conn) return;
    rt.conn = null;
    // Fail any pending permission waiters
    for (const [requestId] of rt.permissions) {
      rt.permissions.delete(requestId);
      this.emit(rt.sessionId, "permission.resolved", { requestId, optionId: null, cancelled: true });
    }
    this.finishBrokenTurn(rt, "connection_lost", "error");
    const detail = code === 0 || signal === "SIGTERM" ? "" : ` (code ${code}${signal ? ", " + signal : ""})`;
    this.emit(rt.sessionId, "notice", { text: "fx engine disconnected" + detail, tone: "warn" });
  }

  async createSession(projectId: string): Promise<{ session: SessionRec; configOptions: ConfigOption[] }> {
    const project = this.store.getProject(projectId);
    if (!project) throw new Error("Unknown project");
    const now = this.tick();
    const rec: SessionRec = {
      id: uid("ses"),
      projectId,
      fxSessionId: null,
      title: "Untitled run",
      createdAt: now,
      updatedAt: now,
      status: "idle",
      mode: "ask",
      turns: 0,
    };
    this.store.addSession(rec);
    const rt = this.runtimeFor(rec);
    rt.creating = true;
    try {
      await this.spawnRuntime(rt, false);
    } catch (err) {
      if (this.disposed) throw err;
      rt.creating = false;
      this.runtimes.delete(rec.id);
      this.emit(rec.id, "session.error", { message: String((err as Error).message || err) });
      this.store.removeSession(rec.id);
      throw err;
    }
    if (this.disposed) throw new Error("Engine is shutting down");
    rt.creating = false;
    const fresh = this.store.getSession(rec.id)!;
    this.emit(rec.id, "session.created", { session: fresh, configOptions: rt.configOptions, capabilities: sanitizeCaps(rt.capabilities) });
    return { session: fresh, configOptions: rt.configOptions };
  }

  private async ensureRuntime(sessionId: string): Promise<Runtime> {
    const rec = this.store.getSession(sessionId);
    if (!rec) throw new Error("Unknown session " + sessionId);
    if (this.closingSessions.has(sessionId)) throw Object.assign(new Error("Session is being removed"), { status: 409 });
    const rt = this.runtimeFor(rec);
    if (rt.connecting) await rt.connecting;
    if (rt.conn && !rt.conn.exited) return rt;
    if (!rt.fxSessionId && rec.fxSessionId) rt.fxSessionId = rec.fxSessionId;
    await this.spawnRuntime(rt, Boolean(rt.fxSessionId));
    return rt;
  }

  /** Attach (resume) an existing stored session to a fresh fx process. Used when reopening after a restart. */
  async attachSession(sessionId: string): Promise<{ ok: boolean; configOptions?: ConfigOption[] }> {
    const rec = this.store.getSession(sessionId);
    if (!rec) throw new Error("Unknown session");
    if (this.closingSessions.has(sessionId)) throw Object.assign(new Error("Session is being removed"), { status: 409 });
    const rt = this.runtimeFor(rec);
    if (rt.connecting) await rt.connecting;
    if (rt.conn && !rt.conn.exited) {
      this.scheduleIdle(rt);
      return { ok: true, configOptions: rt.configOptions };
    }
    await this.spawnRuntime(rt, Boolean(rt.fxSessionId));
    this.scheduleIdle(rt);
    return { ok: true, configOptions: rt.configOptions };
  }

  private onNotification(rt: Runtime, method: string, params: any): void {
    handleNotification(
      {
        store: this.store,
        emit: (sessionId, type, data) => this.emit(sessionId, type, data),
        onToolUpdate: (r, u, isFirst) => this.onToolUpdate(r, u, isFirst),
        applyConfig: (r, res, emit) => this.applyConfig(r, res, emit),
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
        emit: (sessionId, type, data) => this.emit(sessionId, type, data),
        recordSnapshot: (r, p, abs, beforeBytes, existed, snapshotKey, kind) =>
          this.recordSnapshot(r, p, abs, beforeBytes, existed, snapshotKey, kind),
      },
      rt,
      u,
      isFirst,
    );
  }

  private finishFsWriteTool(rt: Runtime, w: PermissionWaiter, status: "completed" | "failed", text: string): void {
    const id = w.fsToolId || "fs_" + w.rpcId;
    const existing = rt.tools.get(id);
    if (!existing) return;
    const updated: ToolState = {
      ...existing,
      status,
      content: [{ type: "content", content: { type: "text", text } }],
    };
    rt.tools.set(id, updated);
    this.emit(rt.sessionId, "tool.update", { tool: updated });
  }

  private recordSnapshot(
    rt: Runtime,
    project: { path: string },
    abs: string,
    beforeBytes: Buffer | null,
    existed: boolean,
    snapshotKey: string | null,
    kind: string | undefined,
  ): void {
    recordSnapshotFile(
      { store: this.store, isDisposed: () => this.disposed, tick: () => this.tick() },
      rt,
      project,
      abs,
      beforeBytes,
      existed,
      snapshotKey,
      kind,
    );
  }

  async restoreSnapshot(sessionId: string, snapshotId: string): Promise<{ ok: boolean; path: string }> {
    const rec = this.store.getSession(sessionId);
    if (!rec) throw Object.assign(new Error("Unknown session"), { status: 404 });
    const snap = this.store.getSnapshot(sessionId, snapshotId);
    if (!snap) throw Object.assign(new Error("Unknown snapshot"), { status: 404 });
    const project = this.store.getProject(rec.projectId);
    if (!project) throw Object.assign(new Error("Unknown project"), { status: 404 });
    const rt = this.runtimes.get(sessionId);
    if (rt && ((rt.turn && !rt.turn.done) || rt.busy > 0 || rt.connecting)) {
      throw Object.assign(new Error("A turn is running in this run; wait for it to finish before restoring a snapshot"), { status: 409 });
    }
    let realRoot: string;
    try {
      if (!fs.statSync(project.path).isDirectory()) throw new Error("not a directory");
      realRoot = fs.realpathSync(project.path);
    } catch {
      throw Object.assign(new Error("Workspace folder no longer exists: " + project.path), { status: 400 });
    }
    const abs = path.resolve(realRoot, snap.path);
    if (abs === realRoot || !abs.startsWith(realRoot + path.sep)) {
      throw Object.assign(new Error("Snapshot path is outside the workspace"), { status: 400 });
    }
    if (isSecretWorkspacePath(realRoot, abs)) throw Object.assign(new Error("secret file cannot be restored"), { status: 400 });
    // Refuse if any existing component along the path is a symlink (a real file replaced by a link
    // to a sibling must not overwrite/unlink that sibling).
    let cur = realRoot;
    for (const seg of path.relative(realRoot, abs).split(path.sep).filter(Boolean)) {
      cur = path.join(cur, seg);
      try {
        const st = fs.lstatSync(cur);
        if (st.isSymbolicLink()) throw Object.assign(new Error("Snapshot path now contains a symlink"), { status: 400 });
        if (st.isDirectory() && cur === abs) throw Object.assign(new Error("Snapshot path is now a folder"), { status: 400 });
      } catch (err) {
        if ((err as { status?: number }).status) throw err;
        break; // remaining components do not exist yet
      }
    }
    if (snap.existed) {
      const before = snap.beforeBase64;
      if (typeof before !== "string") {
        throw Object.assign(new Error("Snapshot data is missing or corrupt; the file was left unchanged"), { status: 400 });
      }
      const bytes = Buffer.from(before, "base64");
      if ((snap.size ?? 0) > 0 && bytes.length !== snap.size) {
        throw Object.assign(new Error("Snapshot data is corrupt (size mismatch); the file was left unchanged"), { status: 400 });
      }
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, bytes);
    } else if (fs.existsSync(abs)) {
      fs.unlinkSync(abs);
    }
    this.emit(sessionId, "notice", { text: "Restored " + snap.path + " to its state before the edit.", tone: "info" });
    return { ok: true, path: snap.path };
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
      { store: this.store, isDisposed: () => this.disposed, tick: () => this.tick() },
      rt,
      project,
      abs,
      content,
      toolCallId,
      snapshotKey,
    );
  }

  private onRequest(rt: Runtime, method: string, params: any, rpcId: number): void {
    handleRequest(
      {
        store: this.store,
        emit: (sessionId, type, data) => this.emit(sessionId, type, data),
        recordSnapshot: (r, p, abs, beforeBytes, existed, snapshotKey, kind) =>
          this.recordSnapshot(r, p, abs, beforeBytes, existed, snapshotKey, kind),
        performFsWrite: (r, p, abs, content, toolCallId, snapshotKey) =>
          this.performFsWrite(r, p, abs, content, toolCallId, snapshotKey),
      },
      rt,
      method,
      params,
      rpcId,
    );
  }

  async prompt(sessionId: string, text: string, rawImages: unknown = []): Promise<{ turnId: string }> {
    const message = String(text ?? "").trim();
    const images = normalizePromptImages(rawImages);
    if (!message && images.length === 0) throw new Error("Empty prompt");
    if (message.length > 256 * 1024) throw Object.assign(new Error("Prompt text too large (max 256 KB)"), { status: 400 });
    const rt = await this.ensureRuntime(sessionId);
    const rec = this.store.getSession(sessionId);
    if (!rec) throw new Error("Unknown session");
    if (!rt.fxSessionId) throw new Error("Session has no fx session");
    if (!rt.conn || rt.conn.exited) throw new Error("Session is not connected");
    if (rt.turn && !rt.turn.done) throw new Error("A turn is already running. Steer or cancel it.");
    if (rt.promptInFlight) throw Object.assign(new Error("Another prompt is in flight (compact or rename); wait for it to finish"), { status: 409 });

    const startedAt = this.tick();
    const turn: TurnRuntime = { id: uid("turn"), startedAt, edits: [], checks: [], done: false, sessionId };
    rt.turn = turn;
    this.clearIdle(rt);
    this.clearCancel(rt);
    rt.approvedWritePaths.clear();
    rt.snapshotKeys.clear();
    const patch: Partial<SessionRec> = {
      status: "running",
      updatedAt: Date.now(),
      turns: (rec.turns || 0) + 1,
    };
    if (!rec.titleLocked && (!rec.title || rec.title === "Untitled run")) patch.title = oneLine(message || "Image prompt", 60);
    const updated = this.store.updateSession(sessionId, patch)!;
    this.emit(sessionId, "session.updated", { session: updated });
    this.emit(sessionId, "user.message", { text: message, turnId: turn.id, ...(images.length ? { images } : {}) });
    this.emit(sessionId, "turn.started", { turnId: turn.id, at: startedAt });

    const blocks: Array<Record<string, unknown>> = [];
    if (message) blocks.push({ type: "text", text: message });
    for (const img of images as PromptImage[]) blocks.push({ type: "image", data: img.data, mimeType: img.mimeType });
    const payload = { sessionId: rt.fxSessionId, prompt: blocks };
    rt.promptInFlight = true;
    rt.conn!
      .request("session/prompt", payload)
      .then((res) => {
        rt.promptInFlight = false;
        this.finishTurn(rt, turn, res, null);
      })
      .catch((err) => {
        rt.promptInFlight = false;
        this.finishTurn(rt, turn, null, err as Error);
      });
    return { turnId: turn.id };
  }

  private finishTurn(rt: Runtime, turn: TurnRuntime, result: any, err: Error | null): void {
    finishTurn(this.turnCtx(), rt, turn, result, err);
  }

  async steer(sessionId: string, text: string): Promise<{ ok: boolean }> {
    const message = text.trim();
    if (!message) throw new Error("Empty steer");
    if (message.length > 64 * 1024) throw new Error("Steer message too large");
    const rt = this.runtimes.get(sessionId);
    if (!rt || !rt.conn || !rt.turn || rt.turn.done) throw new Error("No running turn to steer");
    if (!rt.capabilities?._meta?.fx?.steering) throw new Error("This engine does not support steering");
    const conn = rt.conn;
    conn
      .request("session/prompt", {
        sessionId: rt.fxSessionId,
        prompt: [{ type: "text", text: message }],
        _meta: { fx: { steer: true } },
      })
      .then((res) => {
        const delivered = res?._meta?.fx?.steering;
        if (delivered === "dropped") this.emit(sessionId, "notice", { text: "Steer was dropped (turn ended).", tone: "warn" });
      })
      .catch((err) => {
        this.emit(sessionId, "notice", { text: "Steer failed: " + String((err as Error).message || err) + " — send it as a new prompt.", tone: "warn" });
      });
    this.emit(sessionId, "turn.steered", { text: message });
    return { ok: true };
  }

  cancel(sessionId: string): { ok: boolean } {
    const rt = this.runtimes.get(sessionId);
    if (!rt || !rt.conn || rt.conn.exited) return { ok: true };
    for (const [requestId, w] of rt.permissions) {
      if (w.fsWrite) {
        rt.conn.respondError(w.rpcId, -32003, "Write cancelled");
        this.finishFsWriteTool(rt, w, "failed", "Write cancelled");
      } else rt.conn.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      rt.permissions.delete(requestId);
      this.emit(sessionId, "permission.resolved", { requestId, optionId: null, cancelled: true });
    }
    rt.conn.notify("session/cancel", { sessionId: rt.fxSessionId });
    this.emit(sessionId, "turn.cancel.requested", {});
    this.armCancelGrace(rt);
    return { ok: true };
  }

  resolvePermission(sessionId: string, requestId: string, optionId: string | null): { ok: boolean } {
    const rt = this.runtimes.get(sessionId);
    if (!rt || !rt.conn) throw new Error("Session is not connected");
    const w = rt.permissions.get(requestId);
    if (!w) throw new Error("No pending permission request: " + requestId);
    rt.permissions.delete(requestId);
    const decision = permissionDecision(w.options, optionId);
    if (w.fsWrite) {
      if (decision.allowed) {
        const rec = this.store.getSession(sessionId);
        const project = rec ? this.store.getProject(rec.projectId) : undefined;
        try {
          if (!project || !rt.turn || rt.turn.done) throw new Error("No active turn for file write");
          const freshAbs = resolveWithin(project.path, w.fsWrite.path);
          if (!freshAbs) throw new Error("path outside workspace");
          if (isSecretWriteBlocked(project.path, freshAbs, w.fsWrite.path)) throw new Error("secret file cannot be written by the agent");
          this.performFsWrite(rt, project, freshAbs, w.fsWrite.content, w.toolCallId, w.toolCallId || "fs_perm_" + w.rpcId);
          rt.conn.respond(w.rpcId, {});
          if (decision.always) rt.allowAllWrites = true;
          this.finishFsWriteTool(rt, w, "completed", "Wrote " + w.fsWrite.rel);
        } catch (err) {
          rt.conn.respondError(w.rpcId, -32002, "write failed: " + String((err as Error).message || err));
          this.finishFsWriteTool(rt, w, "failed", "Write failed");
        }
      } else {
        rt.conn.respondError(w.rpcId, -32003, "Write denied by user");
        this.finishFsWriteTool(rt, w, "failed", "Write denied by user");
      }
      this.emit(sessionId, "permission.resolved", { requestId, optionId: optionId || null, cancelled: !decision.allowed });
      if (rt.turn) {
        const rec = this.store.updateSession(sessionId, { status: "running", updatedAt: Date.now() });
        if (rec) this.emit(sessionId, "session.updated", { session: rec });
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
    this.emit(sessionId, "permission.resolved", { requestId, optionId: optionId || null, cancelled: !optionId || !chosen });
    if (rt.turn) {
      const rec = this.store.updateSession(sessionId, { status: "running", updatedAt: Date.now() });
      if (rec) this.emit(sessionId, "session.updated", { session: rec });
    }
    return { ok: true };
  }

  async setConfig(sessionId: string, configId: string, value: string): Promise<ConfigOption[]> {
    const rt = await this.ensureRuntime(sessionId);
    if (!rt.conn) throw new Error("Session is not connected");
    rt.busy += 1;
    this.clearIdle(rt);
    try {
      const res = await rt.conn.request(
        "session/set_config_option",
        {
          sessionId: rt.fxSessionId,
          configId,
          value: String(value),
        },
        15_000,
      );
      if (this.disposed) throw new Error("Engine is shutting down");
      const opt = rt.configOptions.find((o) => o.id === configId);
      if (opt) opt.currentValue = String(value);
      if (res && Array.isArray(res.configOptions)) rt.configOptions = res.configOptions;
      this.applyConfig(rt, { configOptions: rt.configOptions }, true);
      return rt.configOptions;
    } finally {
      rt.busy = Math.max(0, rt.busy - 1);
      this.scheduleIdle(rt);
    }
  }

  async compact(sessionId: string): Promise<{ ok: boolean; usage?: unknown }> {
    const rt = await this.ensureRuntime(sessionId);
    if (!rt.conn) throw new Error("Session is not connected");
    if (rt.turn && !rt.turn.done) throw new Error("Cannot compact while a turn is running");
    if (rt.promptInFlight) throw Object.assign(new Error("Another prompt is in flight; wait for it to finish"), { status: 409 });
    rt.promptInFlight = true;
    rt.busy += 1;
    this.clearIdle(rt);
    try {
      const res = await rt.conn.request(
        "session/prompt",
        {
          sessionId: rt.fxSessionId,
          prompt: [{ type: "text", text: "/compact" }],
        },
        120_000,
      );
      if (this.disposed) throw new Error("Engine is shutting down");
      this.emit(sessionId, "notice", { text: "Context compacted.", tone: "info" });
      return { ok: true, usage: res?.usage ?? null };
    } finally {
      rt.promptInFlight = false;
      rt.busy = Math.max(0, rt.busy - 1);
      this.scheduleIdle(rt);
    }
  }

  async rename(sessionId: string, title: string): Promise<{ ok: boolean; title: string }> {
    if (this.disposed) throw new Error("Engine is shutting down");
    const clean = title.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
    if (!clean) throw new Error("Empty title");
    const rec = this.store.updateSession(sessionId, { title: clean, updatedAt: Date.now(), titleLocked: true });
    if (!rec) throw new Error("Unknown session");
    this.emit(sessionId, "session.info", { title: clean, updatedAt: rec.updatedAt });
    this.emit(sessionId, "session.updated", { session: rec });
    const rt = this.runtimes.get(sessionId);
    if (rt?.conn && !rt.conn.exited && !rt.turn && !rt.connecting && !rt.promptInFlight) {
      rt.promptInFlight = true;
      rt.busy += 1;
      this.clearIdle(rt);
      try {
        await rt.conn.request("session/prompt", { sessionId: rt.fxSessionId, prompt: [{ type: "text", text: "/rename " + clean }] }, 15_000);
      } catch {
        // local title stands even if the engine couldn't rename its stored session
      } finally {
        rt.promptInFlight = false;
        rt.busy = Math.max(0, rt.busy - 1);
        this.scheduleIdle(rt);
      }
    }
    return { ok: true, title: clean };
  }

  async recordLesson(note: string): Promise<{ ok: boolean; output: string }> {
    const text = note.trim();
    if (!text) return { ok: false, output: "empty lesson" };
    return addLesson(text);
  }

  async retro(sessionId: string, note: string): Promise<{ ok: boolean; output: string }> {
    const rec = this.store.getSession(sessionId);
    if (!rec) throw new Error("Unknown session");
    const res = await this.recordLesson(note);
    this.emit(sessionId, "notice", {
      text: res.ok ? "Lesson recorded in the Fleet vault." : "Lesson not recorded: " + res.output,
      tone: res.ok ? "info" : "warn",
    });
    return res;
  }

  private async closeOfflineSession(rec: SessionRec): Promise<void> {
    if (this.disposed) return;
    await closeOfflineSession(this.fxPath, this.store, rec);
  }

  async closeRuntime(sessionId: string, opts: { destroy?: boolean; onlyIfIdle?: boolean } = {}): Promise<void> {
    try {
      await this.closeRuntimeInner(sessionId, opts);
    } finally {
      if (opts.destroy) this.closingSessions.delete(sessionId);
    }
  }

  private async closeRuntimeInner(sessionId: string, opts: { destroy?: boolean; onlyIfIdle?: boolean } = {}): Promise<void> {
    const rec = this.store.getSession(sessionId);
    const rt = this.runtimes.get(sessionId);
    if (!rt) {
      if (opts.destroy && rec) {
        this.closingSessions.add(sessionId);
        await this.closeOfflineSession(rec);
      }
      return;
    }
    if (opts.onlyIfIdle && ((rt.turn && !rt.turn.done) || rt.permissions.size > 0 || rt.busy > 0 || rt.connecting || rt.creating)) {
      return;
    }
    if (opts.destroy) this.closingSessions.add(sessionId);
    rt.closing = true;
    this.clearIdle(rt);
    this.clearCancel(rt);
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
        this.cancel(sessionId);
      } catch {
        // ignore
      }
    }
    for (const [requestId, w] of rt.permissions) {
      try {
        if (w.fsWrite) {
          rt.conn?.respondError(w.rpcId, -32003, "Write cancelled");
          this.finishFsWriteTool(rt, w, "failed", "Write cancelled");
        } else rt.conn?.respond(w.rpcId, { outcome: { outcome: "cancelled" } });
      } catch {
        // ignore
      }
      rt.permissions.delete(requestId);
      this.emit(sessionId, "permission.resolved", { requestId, optionId: null, cancelled: true });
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
      this.finishBrokenTurn(rt, "connection_lost", "idle");
      const conn = rt.conn;
      rt.conn = null;
      try {
        conn.close();
      } catch {
        // ignore
      }
    } else {
      this.finishBrokenTurn(rt, "connection_lost", "idle");
      rt.conn = null;
    }
    this.clearIdle(rt);
    this.runtimes.delete(sessionId);
    if (opts.destroy && !closedOnWire && rec) await this.closeOfflineSession(rec);
  }

  dispose(): void {
    this.disposed = true;
    const pendingCreates: string[] = [];
    for (const [, rt] of this.runtimes) {
      if (rt.creating) pendingCreates.push(rt.sessionId);
      rt.closing = true;
      this.clearIdle(rt);
      this.clearCancel(rt);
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
    for (const id of pendingCreates) this.store.removeSession(id);
    this.runtimes.clear();
    this.closingSessions.clear();
    this.store.saveNow();
  }
}
