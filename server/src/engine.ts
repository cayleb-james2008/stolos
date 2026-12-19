import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { AcpConn } from "./acp.ts";
import { previewForTool, toolCommand, toolPaths } from "./diff.ts";
import { coreInfo, evaluateReceipt, formatReceipt } from "./gate.ts";
import { listSkills, addLesson } from "./fleet.ts";
import { buildSystemPrompt, METHOD_STEPS } from "./method.ts";
import { isSecretWriteBlocked, oneLine, resolveWithin, uid } from "./util.ts";
import { extractExitCode, extractPassed, isCheckTool, isExecuteTool, isMutatingCommand, isMutationTool, isSecretWorkspacePath, normalizePromptImages, normalizedToolPath, permissionDecision, sanitizeCaps, MAX_TOOL_TEXT, capToolStrings } from "./tools.ts";
import type { PermissionWaiter } from "./tools.ts";
import type {
  ConfigOption,
  FleetEvent,
  GateResult,
  PermissionOption,
  PromptImage,
  ReceiptCheck,
  ReceiptEdit,
  SessionRec,
  ToolState,
} from "./types.ts";
import { compactEvents, type Store } from "./store.ts";
import { failOpenTool, isOpenToolStatus, openToolsFromEvents } from "./tool-recovery.ts";

export { extractExitCode, extractPassed } from "./tools.ts";

export const APP_VERSION = "0.2.0";

export function resolveFxPath(): string {
  const candidates = [
    process.env.FLEET_IDE_FX,
    path.join(os.homedir(), ".local", "bin", "fx"),
    "/usr/local/bin/fx",
    "/usr/bin/fx",
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    try {
      fs.accessSync(c, fs.constants.X_OK);
      if (fs.statSync(c).isFile()) return c;
    } catch {
      // keep looking
    }
  }
  return "fx";
}

function newStatusIsSafe(status: string | undefined): boolean {
  return status === "pending";
}

type TurnRuntime = {
  id: string;
  startedAt: number;
  edits: ReceiptEdit[];
  checks: ReceiptCheck[];
  done: boolean;
  sessionId: string;
};

type Runtime = {
  sessionId: string;
  conn: AcpConn | null;
  connecting: Promise<void> | null;
  fxSessionId: string | null;
  capabilities: any;
  configOptions: ConfigOption[];
  commands: Array<{ name: string; description?: string }>;
  tools: Map<string, ToolState>;
  turn: TurnRuntime | null;
  permissions: Map<string, PermissionWaiter>;
  notices: string[];
  approvedWritePaths: Map<string, string | null>;
  allowAllWrites: boolean;
  idleTimer: NodeJS.Timeout | null;
  cancelTimer: NodeJS.Timeout | null;
  detaching: boolean;
  busy: number;
  promptInFlight: boolean;
  closing: boolean;
  creating: boolean;
  snapshotKeys: Set<string>;
};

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
    this.recoverInterrupted();
    this.probeFxVersion();
  }

  private probeFxVersion(): void {
    if (this.fxVersion) return;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(this.fxPath, ["--version"], { stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return;
    }
    let out = "";
    const timer = setTimeout(() => {
      try {
        child.kill("SIGTERM");
      } catch {
        // ignore
      }
    }, 2500);
    timer.unref?.();
    child.stdout?.on("data", (d: Buffer) => {
      out += d.toString();
    });
    child.on("error", () => clearTimeout(timer));
    child.on("close", () => {
      clearTimeout(timer);
      const m = /(\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.]+)?)/.exec(out.trim());
      if (m) this.fxVersion = m[1];
    });
  }

  /** A daemon restart loses in-memory turn and permission waiters; close them cleanly in the event log. */
  private recoverInterrupted(): void {
    for (const session of this.store.listSessions()) {
      const events = this.store.readEvents(session.id, 0);
      if (!events.length) {
        if (session.status === "running" || session.status === "attention") {
          this.store.updateSession(session.id, { status: "idle", updatedAt: Date.now() });
        }
        continue;
      }
      let activeTurn: string | null = null;
      const openPermissions = new Set<string>();
      for (const ev of events) {
        if (ev.type === "turn.started") activeTurn = String(ev.data?.turnId || "turn");
        else if (ev.type === "turn.ended") activeTurn = null;
        else if (ev.type === "permission.request") openPermissions.add(String(ev.data?.requestId || ""));
        else if (ev.type === "permission.resolved") openPermissions.delete(String(ev.data?.requestId || ""));
      }
      const openTools = openToolsFromEvents(events);
      if (!activeTurn && !openPermissions.size && !openTools.length && session.status !== "running" && session.status !== "attention") continue;
      for (const requestId of openPermissions) {
        if (!requestId) continue;
        this.emit(session.id, "permission.resolved", { requestId, optionId: null, cancelled: true, recovered: true });
      }
      for (const tool of openTools) {
        this.emit(session.id, "tool.update", { tool: failOpenTool(tool, "Fleet restarted before this step finished.") });
      }
      if (activeTurn) {
        this.emit(session.id, "turn.ended", { turnId: activeTurn, stopReason: "connection_lost", usage: null, recovered: true });
      }
      // Failing a stale abandoned tool card does not make an idle session fresh: keep its
      // updatedAt so a daemon restart does not reorder the sidebar.
      const turnOrStatusChanged = !!activeTurn || openPermissions.size > 0 || session.status === "running" || session.status === "attention";
      if (turnOrStatusChanged) {
        const updated = this.store.updateSession(session.id, {
          status: "idle",
          updatedAt: Date.now(),
          ...(activeTurn ? { lastStopReason: "connection_lost" } : {}),
        });
        if (updated) this.emit(session.id, "session.updated", { session: updated });
      }
    }
  }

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

  private systemPromptFor(project: { name: string; path: string }): Array<{ type: "text"; text: string }> {
    // fx's ACP server takes systemPrompt as text content blocks (append is the only mode).
    return [{ type: "text", text: buildSystemPrompt(project.name, project.path) }];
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
  fxReady(): boolean {
    const p = this.fxPath;
    const candidates = p.includes("/")
      ? [p]
      : (process.env.PATH || "").split(":").filter(Boolean).map((d) => path.join(d, p));
    return candidates.some((c) => {
      try {
        if (!fs.statSync(c).isFile()) return false;
        fs.accessSync(c, fs.constants.X_OK);
        return true;
      } catch {
        return false;
      }
    });
  }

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

  private spawnRuntime(rt: Runtime, resume: boolean): Promise<void> {
    if (this.disposed) return Promise.reject(new Error("Engine is shutting down"));
    if (this.closingSessions.has(rt.sessionId)) {
      return Promise.reject(Object.assign(new Error("Session is being removed"), { status: 409 }));
    }
    if (rt.connecting) return rt.connecting;
    if (rt.conn && !rt.conn.exited) return Promise.resolve();
    const p = this.connectRuntime(rt, resume).finally(() => {
      if (rt.connecting === p) rt.connecting = null;
    });
    rt.connecting = p;
    return p;
  }

  private async connectRuntime(rt: Runtime, resume: boolean): Promise<void> {
    const rec = this.store.getSession(rt.sessionId);
    if (!rec) throw new Error("Unknown session " + rt.sessionId);
    const project = this.store.getProject(rec.projectId);
    if (!project) throw new Error("Unknown project for session " + rt.sessionId);
    try {
      if (!fs.statSync(project.path).isDirectory()) throw new Error("not a directory");
    } catch {
      throw new Error("Workspace folder no longer exists: " + project.path);
    }
    if (rt.conn && !rt.conn.exited) return;

    const logsDir = path.join(this.store.dir, "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    const logFile = path.join(logsDir, "fx-" + rec.id + ".log");
    const args = ["acp", "--permission-mode", rec.mode || "ask", "--log-file", logFile];
    const conn = new AcpConn({ command: this.fxPath, args, cwd: project.path });
    rt.conn = conn;
    rt.detaching = false;
    conn.onLog = (line) => {
      try {
        fs.appendFileSync(logFile, line);
      } catch {
        // ignore
      }
    };
    conn.onNotification = (method, params) => {
      if (rt.detaching || rt.conn !== conn) return;
      this.onNotification(rt, method, params);
    };
    conn.onRequest = (method, params, id) => {
      if (rt.detaching || rt.conn !== conn) {
        try {
          if (method === "session/request_permission") conn.respond(id, { outcome: { outcome: "cancelled" } });
          else conn.respondError(id, -32003, "Session connection is closing");
        } catch {
          // ignore
        }
        return;
      }
      this.onRequest(rt, method, params, id);
    };
    conn.onExit = (code, signal) => this.onConnExit(rt, conn, code, signal);

    const sysPrompt = this.systemPromptFor(project);
    try {
      const init = await conn.request(
        "initialize",
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
          },
          clientInfo: { name: "fleet-ide", title: "Fleet IDE", version: APP_VERSION },
        },
        30_000,
      );
      if (this.disposed) throw new Error("Engine is shutting down");
      rt.capabilities = init?.agentCapabilities || {};
      if (Array.isArray(init?.authMethods)) rt.capabilities.authMethods = init.authMethods;
      let resumeLost = false;
      if (resume && rt.fxSessionId) {
        const sessionToResume = rt.fxSessionId;
        try {
          const res = await conn.request(
            "session/resume",
            {
              sessionId: sessionToResume,
              cwd: project.path,
              mcpServers: [],
              systemPrompt: sysPrompt,
            },
            30_000,
          );
          if (this.disposed) throw new Error("Engine is shutting down");
          this.applyConfig(rt, res, true);
        } catch (err) {
          const message = String((err as Error)?.message || err);
          if (!/session.*not\s*found|unknown session/i.test(message)) throw err;
          resumeLost = true;
          rt.fxSessionId = null;
        }
      }
      if (!rt.fxSessionId) {
        const res = await conn.request(
          "session/new",
          {
            cwd: project.path,
            mcpServers: [],
            systemPrompt: sysPrompt,
          },
          30_000,
        );
        if (this.disposed) throw new Error("Engine is shutting down");
        if (!res?.sessionId) throw new Error("fx did not return a session id");
        rt.fxSessionId = res.sessionId;
        this.store.updateSession(rec.id, { fxSessionId: res.sessionId });
        this.applyConfig(rt, res, resumeLost);
        if (resumeLost && (this.store.getSession(rec.id)?.turns || 0) > 0) {
          this.emit(rec.id, "notice", {
            text: "The engine could not resume the previous context; started a fresh context for this run.",
            tone: "warn",
          });
        }
      }
    } catch (err) {
      try {
        conn.close();
      } catch {
        // ignore
      }
      if (rt.conn === conn) rt.conn = null;
      rt.detaching = false;
      throw err;
    }
    if (!this.disposed) this.scheduleIdle(rt);
  }

  /** Finish an in-flight turn after the connection is gone, with the receipt seen so far. */
  private finishBrokenTurn(rt: Runtime, stopReason: string, status: SessionRec["status"]): void {
    if (this.disposed || !rt.turn || rt.turn.done) return;
    this.clearCancel(rt);
    if (!this.store.getSession(rt.sessionId)) {
      rt.turn.done = true;
      rt.turn = null;
      rt.permissions.clear();
      return;
    }
    const turn = rt.turn;
    turn.done = true;
    rt.turn = null;
    this.resolvePendingPermissions(rt);
    this.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The engine disconnected before this step finished.");
    const rec = this.store.updateSession(rt.sessionId, { status, updatedAt: Date.now(), lastStopReason: stopReason });
    this.emit(rt.sessionId, "turn.ended", { turnId: turn.id, stopReason, usage: null });
    const endedAt = this.tick();
    const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks);
    const g = evaluateReceipt(receipt, { dir: path.join(this.store.dir, "gate-tmp") });
    g.checks = turn.checks;
    g.edits = turn.edits;
    this.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
    if (rec) this.emit(rt.sessionId, "session.updated", { session: rec });
    try {
      this.store.compactSessionLog(rt.sessionId);
    } catch {
      // compaction is maintenance; never break a finished turn
    }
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
    if (rt.detaching) return;
    if (method !== "session/update") return;
    const u = params?.update;
    if (!u || typeof u !== "object") return;
    const su = String(u.sessionUpdate || "");
    switch (su) {
      case "agent_message_chunk":
      case "agent_thought_chunk": {
        const text = u.content && u.content.type === "text" ? String(u.content.text ?? "") : "";
        if (!text) return;
        this.emit(rt.sessionId, "message.delta", {
          messageId: String(u.messageId || ""),
          role: su === "agent_message_chunk" ? "agent" : "thought",
          text,
        });
        return;
      }
      case "user_message_chunk": {
        const text = u.content && u.content.type === "text" ? String(u.content.text ?? "") : "";
        if (!text) return;
        this.emit(rt.sessionId, "message.delta", { messageId: String(u.messageId || "user"), role: "user", text });
        return;
      }
      case "tool_call":
      case "tool_call_update":
        this.onToolUpdate(rt, u, su === "tool_call");
        return;
      case "session_info_update": {
        const rec = this.store.getSession(rt.sessionId);
        if (!rec || rec.titleLocked) return;
        const title = typeof u.title === "string" && u.title.trim() ? u.title.trim() : rec.title;
        if (title === rec.title) return;
        const updated = this.store.updateSession(rt.sessionId, { title, updatedAt: Date.now() })!;
        this.emit(rt.sessionId, "session.info", { title: updated.title, updatedAt: updated.updatedAt });
        this.emit(rt.sessionId, "session.updated", { session: updated });
        return;
      }
      case "available_commands_update": {
        rt.commands = Array.isArray(u.availableCommands) ? u.availableCommands : [];
        this.emit(rt.sessionId, "commands", { commands: rt.commands });
        return;
      }
      case "usage_update":
        this.emit(rt.sessionId, "usage", { used: u.used ?? null, size: u.size ?? null });
        return;
      case "config_option_update": {
        if (Array.isArray(u.configOptions)) {
          rt.configOptions = u.configOptions;
          this.applyConfig(rt, { configOptions: u.configOptions }, true);
        }
        return;
      }
      case "current_mode_update": {
        if (typeof u.currentModeId === "string") {
          const rec = this.store.updateSession(rt.sessionId, { mode: u.currentModeId });
          if (rec) this.emit(rt.sessionId, "session.updated", { session: rec });
        }
        return;
      }
      case "plan": {
        this.emit(rt.sessionId, "plan", { entries: u.entries || [] });
        return;
      }
      case "notice": {
        const text = typeof u.text === "string" ? u.text : typeof u.message === "string" ? u.message : "";
        if (text) this.emit(rt.sessionId, "notice", { text, tone: u.tone || "info" });
        return;
      }
      default:
        return;
    }
  }

  private onToolUpdate(rt: Runtime, u: any, isFirst: boolean): void {
    const id = String(u.toolCallId || "");
    if (!id) return;
    const existing = rt.tools.get(id);
    const first = !existing;
    const merged: ToolState = existing ? { ...existing } : { toolCallId: id, status: String(u.status || "pending") };
    const hadRawInput = Boolean(existing && existing.rawInput !== undefined);
    for (const k of ["name", "title", "kind", "status", "rawInput", "rawOutput", "content", "locations"] as const) {
      if (u[k] !== undefined) (merged as any)[k] = u[k];
    }
    if (merged.rawInput !== undefined) merged.rawInput = capToolStrings(merged.rawInput, MAX_TOOL_TEXT, false);
    if (merged.rawOutput !== undefined) merged.rawOutput = capToolStrings(merged.rawOutput, MAX_TOOL_TEXT, true);
    if (merged.content !== undefined) merged.content = capToolStrings(merged.content, MAX_TOOL_TEXT, true) as ToolState["content"];
    if (u._meta && typeof u._meta === "object") merged.meta = { ...(merged.meta || {}), ...u._meta };
    if (!merged.status) merged.status = "pending";

    const rawInputChanged = u.rawInput !== undefined && JSON.stringify(u.rawInput) !== JSON.stringify(existing?.rawInput);
    const kindChanged = u.kind !== undefined && existing?.kind !== u.kind;
    const project = this.store.getProject(this.store.getSession(rt.sessionId)?.projectId || "");
    if (project && merged.rawInput !== undefined && (first || !hadRawInput || rawInputChanged || kindChanged)) {
      // Only trust a "same bytes" preview when it is computed before the tool finishes; a preview
      // computed on the completion update may read the post-edit file as the before state.
      const observedBefore = newStatusIsSafe(merged.status);
      merged.diff = previewForTool(project.path, merged, (abs, beforeBytes, existed) => {
        if (observedBefore && isMutationTool(merged)) {
          this.recordSnapshot(rt, project, abs, beforeBytes, existed, id, merged.kind || merged.name);
        }
      });
      if (merged.diff && !observedBefore) merged.diff = { ...merged.diff, changed: true };
    }

    const prevStatus = existing?.status;
    const newStatus = merged.status;
    const finished = (newStatus === "completed" || newStatus === "failed") && prevStatus !== newStatus;
    if (finished && rt.turn) {
      const at = this.tick();
      if (isMutationTool(merged) && newStatus === "completed") {
        const rawEditPath = toolPaths(merged.rawInput);
        const editPath = rawEditPath ? normalizedToolPath(rawEditPath, project?.path) : null;
        // A write that leaves an existing file byte-identical is not a change; don't count it as an edit.
        const noOpEdit =
          merged.kind === "edit" &&
          Boolean(merged.diff) &&
          (merged.diff!.changed !== undefined
            ? merged.diff!.changed === false
            : !merged.diff!.created && merged.diff!.additions === 0 && merged.diff!.deletions === 0);
        if (!noOpEdit && !rt.turn.edits.some((e) => e.toolCallId === id && e.path === editPath)) {
          const anonymous = [...rt.turn.edits].reverse().find((e) => !e.toolCallId && e.path === editPath);
          if (anonymous) anonymous.toolCallId = id;
          else rt.turn.edits.push({ path: editPath, at, toolCallId: id, kind: merged.kind || merged.name || "edit" });
        }
      }
      if (isExecuteTool(merged)) {
        const command = toolCommand(merged.rawInput);
        // Shell commands that write files are edits even when the engine did not report an edit tool;
        // a failed command may have written a partial file before exiting.
        if (isMutatingCommand(command) && !rt.turn.edits.some((e) => e.toolCallId === id && e.kind === "shell")) {
          rt.turn.edits.push({ path: null, at, toolCallId: id, kind: "shell" });
        }
      }
      if (isCheckTool(merged)) {
        const exitCode = extractExitCode(merged);
        const passed = extractPassed(merged, exitCode);
        rt.turn.checks.push({
          command: toolCommand(merged.rawInput) || merged.title || merged.name || "command",
          exitCode,
          passed,
          at,
          toolCallId: id,
        });
      }
    }

    rt.tools.set(id, merged);
    this.emit(rt.sessionId, first ? "tool.call" : "tool.update", { tool: merged });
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
    if (this.disposed || !rt.turn || rt.turn.done) return;
    if (isSecretWorkspacePath(project.path, abs)) return;
    if (existed && (!beforeBytes || beforeBytes.length > 2 * 1024 * 1024)) return;
    const rel = path.relative(project.path, abs) || path.basename(abs);
    const key = rt.turn.id + ":" + (snapshotKey || "") + ":" + rel;
    if (rt.snapshotKeys.has(key)) return;
    rt.snapshotKeys.add(key);
    try {
      this.store.saveSnapshot({
        id: uid("snap"),
        sessionId: rt.sessionId,
        path: rel,
        existed,
        beforeBase64: existed && beforeBytes ? beforeBytes.toString("base64") : null,
        size: existed && beforeBytes ? beforeBytes.length : 0,
        at: this.tick(),
        turnId: rt.turn.id,
        ...(snapshotKey ? { toolCallId: snapshotKey } : {}),
        ...(kind ? { kind } : {}),
      });
    } catch {
      // snapshot failures must not break a write
    }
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
    if (isSecretWorkspacePath(project.path, abs)) throw new Error("secret file cannot be written by the agent");
    let beforeBytes: Buffer | null = null;
    let existed = false;
    try {
      existed = true;
      // Only read the old bytes when they can be snapshotted (2 MB cap, as in recordSnapshot);
      // reading a huge target whole just to compare would stall the daemon.
      if (fs.statSync(abs).size <= 2 * 1024 * 1024) beforeBytes = fs.readFileSync(abs);
    } catch {
      existed = false;
      beforeBytes = null;
    }
    // Same bytes: the write is a no-op and must not be recorded as an edit or touch the file.
    if (beforeBytes !== null && beforeBytes.equals(Buffer.from(content, "utf8"))) return;
    // Snapshot first so a partial/failed write still leaves a way back.
    if (rt.turn && !rt.turn.done) {
      this.recordSnapshot(rt, project, abs, beforeBytes, existed, snapshotKey || toolCallId || null, "edit");
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
    if (rt.turn && !rt.turn.done) {
      const rel = path.relative(project.path, abs) || path.basename(abs);
      const recorded = toolCallId && rt.turn.edits.some((e) => e.toolCallId === toolCallId && e.path === rel);
      if (!recorded) rt.turn.edits.push({ path: rel, at: this.tick(), kind: "edit", toolCallId: toolCallId || undefined });
    }
  }

  private onRequest(rt: Runtime, method: string, params: any, rpcId: number): void {
    const rec = this.store.getSession(rt.sessionId);
    const project = rec ? this.store.getProject(rec.projectId) : undefined;
    const conn = rt.conn;
    if (!conn) return;

    if (method === "session/request_permission") {
      const requestId = uid("perm");
      const incoming = params?.toolCall && typeof params.toolCall === "object" ? params.toolCall : {};
      const toolCallId = typeof incoming.toolCallId === "string" ? incoming.toolCallId : null;
      let merged: ToolState | null = toolCallId ? rt.tools.get(toolCallId) || null : null;
      if (toolCallId) {
        const base: ToolState = merged ? { ...merged } : { toolCallId, status: "pending" };
        for (const k of ["name", "title", "kind", "rawInput", "rawOutput", "content", "locations"] as const) {
          // Fill details only; keep richer info already reported by the tool_call update.
          if (incoming[k] !== undefined && (base[k] === undefined || base[k] === "" || (k === "title" && !merged))) {
            (base as any)[k] = incoming[k];
          }
        }
        if (base.rawInput !== undefined) base.rawInput = capToolStrings(base.rawInput, MAX_TOOL_TEXT, false);
        if (base.rawOutput !== undefined) base.rawOutput = capToolStrings(base.rawOutput, MAX_TOOL_TEXT, true);
        if (base.content !== undefined) base.content = capToolStrings(base.content, MAX_TOOL_TEXT, true) as ToolState["content"];
        if (project && base.rawInput !== undefined && !base.diff) {
          const preview = previewForTool(project.path, base, (abs, beforeBytes, existed) => {
            if (isMutationTool(base)) {
              this.recordSnapshot(rt, project, abs, beforeBytes, existed, toolCallId, base.kind || base.name);
            }
          });
          if (preview) base.diff = preview;
        }
        merged = base;
        rt.tools.set(toolCallId, base);
      }
      const options: PermissionOption[] = Array.isArray(params?.options) ? params.options : [];
      let mutationPath: string | undefined;
      if (merged && project && isMutationTool(merged)) {
        const rel = toolPaths(merged.rawInput);
        if (rel) mutationPath = resolveWithin(project.path, rel) || undefined;
      }
      rt.permissions.set(requestId, {
        rpcId,
        sessionId: rt.sessionId,
        requestId,
        toolCallId,
        requestedAt: Date.now(),
        options,
        mutationPath,
      });
      if (rec && rt.turn) {
        const updated = this.store.updateSession(rt.sessionId, { status: "attention", updatedAt: Date.now() })!;
        this.emit(rt.sessionId, "session.updated", { session: updated });
      }
      this.emit(rt.sessionId, "permission.request", {
        requestId,
        toolCallId,
        tool: merged,
        toolCall: merged,
        options,
      });
      return;
    }

    if (method === "fs/read_text_file") {
      if (!project) return conn.respondError(rpcId, -32603, "no project");
      const requested = String(params?.path || "");
      const abs = resolveWithin(project.path, requested);
      if (!abs) return conn.respondError(rpcId, -32602, "path outside workspace");
      // Check both the requested lexical path and the resolved target: a secret-named symlink to a
      // visible target must not bypass the guard.
      const lexical = path.resolve(project.path, requested);
      if (isSecretWorkspacePath(project.path, abs) || isSecretWorkspacePath(project.path, lexical)) {
        return conn.respondError(rpcId, -32602, "secret file cannot be read by the agent");
      }
      try {
        if (fs.statSync(abs).size > 2 * 1024 * 1024) {
          return conn.respondError(rpcId, -32602, "file too large for agent read (max 2 MB)");
        }
        let content = fs.readFileSync(abs, "utf8");
        if (typeof params?.line === "number" || typeof params?.limit === "number") {
          const lines = content.split("\n");
          const start = Math.max(0, (Number(params.line) || 1) - 1);
          const count = Number(params.limit) > 0 ? Number(params.limit) : 2000;
          content = lines.slice(start, start + count).join("\n");
        }
        conn.respond(rpcId, { content });
      } catch (err) {
        conn.respondError(rpcId, -32002, "read failed: " + String((err as Error).message || err));
      }
      return;
    }

    if (method === "fs/write_text_file") {
      if (!project) return conn.respondError(rpcId, -32603, "no project");
      const abs = resolveWithin(project.path, String(params?.path || ""));
      if (!abs) return conn.respondError(rpcId, -32602, "path outside workspace");
      if (isSecretWriteBlocked(project.path, abs, String(params?.path || ""))) {
        return conn.respondError(rpcId, -32602, "secret file cannot be written by the agent");
      }
      if (!rt.turn || rt.turn.done) return conn.respondError(rpcId, -32002, "No active turn for file write");
      const content = String(params?.content ?? "");
      const mode = String(rec?.mode || "ask");
      const trustMode = mode === "auto" || mode === "full-access";
      const autoApproved = trustMode || rt.allowAllWrites || rt.approvedWritePaths.has(abs);
      if (autoApproved) {
        const approvedToolId = rt.approvedWritePaths.get(abs) || null;
        rt.approvedWritePaths.delete(abs);
        try {
          this.performFsWrite(rt, project, abs, content, approvedToolId, approvedToolId || "fs_rpc_" + rpcId);
          conn.respond(rpcId, {});
        } catch (err) {
          conn.respondError(rpcId, -32002, "write failed: " + String((err as Error).message || err));
        }
        return;
      }
      const rel = path.relative(project.path, abs) || path.basename(abs);
      const requestId = uid("perm");
      // Reuse the engine's own pending edit tool for the same path when fx already announced it, so
      // one write is one tool card and one diff; otherwise create a synthetic tool card.
      let matchedTool: ToolState | null = null;
      for (const [, candidate] of rt.tools) {
        if (!candidate || candidate.status === "completed" || candidate.status === "failed") continue;
        if (!isMutationTool(candidate)) continue;
        const candidatePath = toolPaths(candidate.rawInput);
        if (!candidatePath) continue;
        if (resolveWithin(project.path, candidatePath) === abs) {
          matchedTool = candidate;
          break;
        }
      }
      let tool: ToolState;
      if (matchedTool) {
        const baseInput =
          matchedTool.rawInput && typeof matchedTool.rawInput === "object" && !Array.isArray(matchedTool.rawInput)
            ? { ...(matchedTool.rawInput as Record<string, unknown>) }
            : {};
        if (typeof baseInput.path !== "string" && typeof baseInput.file_path !== "string") baseInput.path = rel;
        const hasContent = ["content", "contents", "text", "old_string", "new_string", "oldText", "newText", "edits"].some(
          (k) => baseInput[k] !== undefined,
        );
        if (!hasContent) baseInput.content = content;
        const mergedForPreview: ToolState = { ...matchedTool, rawInput: baseInput };
        const preview = matchedTool.diff ?? previewForTool(project.path, mergedForPreview);
        tool = { ...mergedForPreview, ...(preview ? { diff: preview } : {}) };
        rt.tools.set(tool.toolCallId, tool);
        this.emit(rt.sessionId, "tool.update", { tool });
      } else {
        tool = {
          toolCallId: "fs_" + rpcId,
          name: "write_file",
          title: "Write file",
          kind: "edit",
          status: "pending",
          rawInput: { path: rel, content },
        };
        const preview = previewForTool(project.path, tool);
        if (preview) tool.diff = preview;
      }
      const options: PermissionOption[] = [
        { optionId: "allow_once", name: "Allow once", kind: "allow_once" },
        { optionId: "allow_always", name: "Allow for this session", kind: "allow_always" },
        { optionId: "reject_once", name: "Reject", kind: "reject_once" },
      ];
      rt.permissions.set(requestId, {
        rpcId,
        sessionId: rt.sessionId,
        requestId,
        toolCallId: tool.toolCallId,
        requestedAt: Date.now(),
        options,
        fsWrite: { path: String(params?.path || ""), rel, content },
        fsToolId: tool.toolCallId,
      });
      if (!matchedTool) {
        rt.tools.set(tool.toolCallId, tool);
        this.emit(rt.sessionId, "tool.call", { tool });
      }
      const updated = this.store.updateSession(rt.sessionId, { status: "attention", updatedAt: Date.now() });
      if (updated) this.emit(rt.sessionId, "session.updated", { session: updated });
      this.emit(rt.sessionId, "permission.request", {
        requestId,
        toolCallId: tool.toolCallId,
        tool,
        toolCall: tool,
        options,
      });
      return;
    }

    conn.respondError(rpcId, -32601, "Method not implemented by Fleet IDE: " + method);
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
    if (this.disposed || turn.done) return;
    this.clearCancel(rt);
    turn.done = true;
    const endedAt = this.tick();
    const stopReason = String(result?.stopReason || (err ? "error" : "unknown"));
    const usage = result?.usage || null;
    const rec = this.store.updateSession(rt.sessionId, {
      status: err ? "error" : "idle",
      updatedAt: Date.now(),
      lastStopReason: stopReason,
    });
    rt.turn = null;
    this.resolvePendingPermissions(rt);
    this.failOpenTools(rt, stopReason === "cancelled" ? "The turn was cancelled before this step finished." : "The turn ended before this step finished.");
    this.emit(rt.sessionId, "turn.ended", {
      turnId: turn.id,
      stopReason,
      usage,
      error: err ? String(err.message || err) : undefined,
    });
    const receipt = formatReceipt(turn.id, turn.startedAt, endedAt, stopReason, turn.edits, turn.checks);
    const g: GateResult = evaluateReceipt(receipt, { dir: path.join(this.store.dir, "gate-tmp") });
    g.checks = turn.checks;
    g.edits = turn.edits;
    this.emit(rt.sessionId, "gate", { result: g, turnId: turn.id });
    if (rec) this.emit(rt.sessionId, "session.updated", { session: rec });
    try {
      this.store.compactSessionLog(rt.sessionId);
    } catch {
      // compaction is maintenance; never break a finished turn
    }
    this.scheduleIdle(rt);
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
    if (this.disposed || !rec.fxSessionId || (rec.turns || 0) === 0) return;
    const project = this.store.getProject(rec.projectId);
    if (!project) return;
    try {
      if (!fs.statSync(project.path).isDirectory()) return;
    } catch {
      return;
    }
    const conn = new AcpConn({
      command: this.fxPath,
      args: ["acp", "--permission-mode", rec.mode || "ask"],
      cwd: project.path,
    });
    try {
      await conn.request(
        "initialize",
        {
          protocolVersion: 1,
          clientCapabilities: {
            fs: { readTextFile: true, writeTextFile: true },
          },
          clientInfo: { name: "fleet-ide", title: "Fleet IDE", version: APP_VERSION },
        },
        5_000,
      );
      await Promise.race([
        conn.request("session/close", { sessionId: rec.fxSessionId }, 3_000),
        new Promise((resolve) => setTimeout(resolve, 1_200)),
      ]);
    } catch {
      // the fx session may already be gone
    } finally {
      try {
        conn.close();
      } catch {
        // ignore
      }
    }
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
