import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, sha256, uid } from "./util.ts";
import type { FleetEvent, ProjectRec, SessionRec, SnapshotMeta, SnapshotRec, State } from "./types.ts";

const EMPTY: State = { version: 1, projects: [], sessions: [] };
const SAFE_ID = /^[A-Za-z0-9_-]+$/;

/** Merge consecutive streamed deltas and repeated tool updates without changing the final transcript state. */
export function compactEvents(events: FleetEvent[]): FleetEvent[] {
  const out: FleetEvent[] = [];
  let turnId = "";
  let pendingDelta: FleetEvent | null = null;
  let pendingDeltaKey = "";
  let pendingTool: FleetEvent | null = null;
  let pendingToolId = "";
  const flushDelta = () => {
    if (pendingDelta) out.push(pendingDelta);
    pendingDelta = null;
    pendingDeltaKey = "";
  };
  const flushTool = () => {
    if (pendingTool) out.push(pendingTool);
    pendingTool = null;
    pendingToolId = "";
  };
  for (const ev of events) {
    if (ev.type === "message.delta") {
      flushTool();
      const d = ev.data || {};
      const key = turnId + "|" + String(d.role || "") + "|" + String(d.messageId || "");
      if (pendingDelta && pendingDeltaKey === key) {
        pendingDelta = { ...ev, data: { ...ev.data, text: String(pendingDelta.data.text ?? "") + String(d.text ?? "") } };
      } else {
        flushDelta();
        pendingDelta = { ...ev, data: { ...ev.data } };
        pendingDeltaKey = key;
      }
      continue;
    }
    flushDelta();
    if (ev.type === "tool.update") {
      const id = String((ev.data as { tool?: { toolCallId?: string } } | undefined)?.tool?.toolCallId || "");
      if (id && pendingTool && pendingToolId === id) {
        pendingTool = ev;
      } else {
        flushTool();
        pendingTool = ev;
        pendingToolId = id;
      }
      continue;
    }
    flushTool();
    if (ev.type === "turn.started") turnId = String(ev.data?.turnId || "turn");
    else if (ev.type === "turn.ended") turnId = "";
    out.push(ev);
  }
  flushDelta();
  flushTool();
  return out;
}

function nameFor(folder: string): string {
  const base = path.basename(folder);
  return base || folder;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function isValidState(raw: unknown): raw is State {
  if (!isRecord(raw) || raw.version !== 1) return false;
  if (!Array.isArray(raw.projects) || !Array.isArray(raw.sessions)) return false;
  const projectsOk = raw.projects.every(
    (p) => isRecord(p) && typeof p.id === "string" && typeof p.path === "string" && typeof p.name === "string" && typeof p.addedAt === "number",
  );
  const sessionsOk = raw.sessions.every(
    (s) =>
      isRecord(s) &&
      typeof s.id === "string" &&
      typeof s.projectId === "string" &&
      typeof s.title === "string" &&
      (s.fxSessionId === null || typeof s.fxSessionId === "string") &&
      typeof s.createdAt === "number" &&
      typeof s.updatedAt === "number" &&
      typeof s.status === "string" &&
      typeof s.turns === "number",
  );
  return projectsOk && sessionsOk;
}

export class Store {
  readonly dir: string;
  readonly statePath: string;
  state: State = structuredClone(EMPTY);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private logStates = new Map<string, { size: number; mtimeMs: number }>();
  private mergeCandidates = new Map<string, number>();
  private lastAppendError = "";
  private eventCache = new Map<string, { size: number; mtimeMs: number; events: FleetEvent[] }>();

  constructor(dir?: string) {
    this.dir = dir || process.env.FLEET_IDE_DATA || path.join(os.homedir(), ".local", "share", "fleet-ide");
    this.statePath = path.join(this.dir, "state.json");
    fs.mkdirSync(this.dir, { recursive: true });
  }

  private quarantineState(): void {
    try {
      fs.renameSync(this.statePath, this.statePath + ".corrupt-" + Date.now());
    } catch {
      // the broken file stays in place; nothing is deleted
    }
  }

  load(): void {
    let text: string | null = null;
    try {
      text = fs.readFileSync(this.statePath, "utf8");
    } catch {
      text = null;
    }
    this.state = structuredClone(EMPTY);
    if (text !== null) {
      try {
        const raw: unknown = JSON.parse(text);
        if (isValidState(raw)) {
          this.state = { version: 1, projects: raw.projects, sessions: raw.sessions };
        } else {
          this.quarantineState();
        }
      } catch {
        this.quarantineState();
      }
    }
    // Anything previously marked running is idle after a restart.
    for (const s of this.state.sessions) {
      if (s.status === "running") s.status = "idle";
    }
  }

  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      const tmp = this.statePath + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
      fs.renameSync(tmp, this.statePath);
    } catch (err) {
      // A transient fs error (disk full, read-only data dir) must not kill the daemon from the
      // save timer; in-memory state is kept and the next save retries.
      console.error("[fleet-ide] state save failed: " + String((err as Error).message || err));
    }
  }

  scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.saveNow(), 120);
  }

  listProjects(): ProjectRec[] {
    return [...this.state.projects].sort((a, b) => a.addedAt - b.addedAt);
  }

  getProject(id: string): ProjectRec | undefined {
    return this.state.projects.find((p) => p.id === id);
  }

  addProject(folder: string): ProjectRec {
    const abs = path.resolve(expandHome(folder.trim()));
    let real = abs;
    try {
      if (!fs.statSync(abs).isDirectory()) throw new Error("not a directory");
      real = fs.realpathSync(abs);
    } catch {
      throw new Error("Folder does not exist: " + abs);
    }
    const existing = this.state.projects.find((p) => p.path === real);
    if (existing) return existing;
    const rec: ProjectRec = { id: uid("prj"), path: real, name: nameFor(real), addedAt: Date.now() };
    this.state.projects.push(rec);
    this.scheduleSave();
    return rec;
  }

  removeProject(id: string): boolean {
    const before = this.state.projects.length;
    if (!this.state.projects.some((p) => p.id === id)) return false;
    for (const s of this.state.sessions.filter((s) => s.projectId === id)) {
      this.removeSession(s.id);
    }
    this.state.projects = this.state.projects.filter((p) => p.id !== id);
    if (this.state.projects.length !== before) {
      this.scheduleSave();
      return true;
    }
    return false;
  }

  listSessions(projectId?: string): SessionRec[] {
    const all = projectId ? this.state.sessions.filter((s) => s.projectId === projectId) : this.state.sessions;
    return [...all].sort((a, b) => b.updatedAt - a.updatedAt);
  }

  getSession(id: string): SessionRec | undefined {
    return this.state.sessions.find((s) => s.id === id);
  }

  addSession(rec: SessionRec): SessionRec {
    this.state.sessions.push(rec);
    this.scheduleSave();
    return rec;
  }

  updateSession(id: string, patch: Partial<SessionRec>): SessionRec | undefined {
    const rec = this.getSession(id);
    if (!rec) return undefined;
    Object.assign(rec, patch);
    this.scheduleSave();
    return rec;
  }

  removeSession(id: string): boolean {
    const before = this.state.sessions.length;
    this.state.sessions = this.state.sessions.filter((s) => s.id !== id);
    if (this.state.sessions.length !== before) {
      for (const file of [this.sessionLogPath(id), this.fxLogPath(id)]) {
        try {
          fs.unlinkSync(file);
        } catch {
          // the log may not exist
        }
      }
      this.logStates.delete(id);
      this.mergeCandidates.delete(id);
      this.eventCache.delete(id);
      if (SAFE_ID.test(id)) {
        try {
          fs.rmSync(path.join(this.dir, "snapshots", id), { recursive: true, force: true });
        } catch {
          // snapshots folder may not exist
        }
      }
      this.scheduleSave();
      return true;
    }
    return false;
  }

  // ---- per-session event log ----
  sessionLogPath(sessionId: string): string {
    return path.join(this.dir, "sessions", sessionId + ".jsonl");
  }

  fxLogPath(sessionId: string): string {
    return path.join(this.dir, "logs", "fx-" + sessionId + ".log");
  }

  appendEvent(ev: FleetEvent): void {
    try {
      this.appendEventInner(ev);
      this.lastAppendError = "";
    } catch (err) {
      // Logging must never crash the daemon (disk full etc.): drop this append, warn once per error.
      const msg = String((err as Error)?.message || err);
      if (msg !== this.lastAppendError) {
        this.lastAppendError = msg;
        console.error("[fleet-ide] session log append failed (event dropped): " + msg);
      }
    }
  }

  private appendEventInner(ev: FleetEvent): void {
    if (!ev.sessionId) return;
    const file = this.sessionLogPath(ev.sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const line = JSON.stringify(ev) + "\n";
    let size = 0;
    let needTailCheck = true;
    let before: fs.Stats | null = null;
    try {
      before = fs.statSync(file);
      size = before.size;
      const known = this.logStates.get(ev.sessionId);
      if (known && known.size === before.size && known.mtimeMs === before.mtimeMs) needTailCheck = false;
    } catch {
      size = 0;
      needTailCheck = false;
    }
    let prefix = "";
    if (needTailCheck && size > 0) {
      const fd = fs.openSync(file, "r");
      const last = Buffer.alloc(1);
      try {
        fs.readSync(fd, last, 0, 1, size - 1);
      } finally {
        fs.closeSync(fd);
      }
      // A crash (or another writer, even same-size rewrite) can leave a torn last line; terminate it first.
      if (last[0] !== 10) prefix = "\n";
    }
    fs.appendFileSync(file, prefix + line);
    try {
      const after = fs.statSync(file);
      this.logStates.set(ev.sessionId, { size: after.size, mtimeMs: after.mtimeMs });
    } catch {
      this.logStates.set(ev.sessionId, { size: size + Buffer.byteLength(prefix + line), mtimeMs: before?.mtimeMs ?? 0 });
    }
    if (ev.type === "message.delta" || ev.type === "tool.update") {
      this.mergeCandidates.set(ev.sessionId, (this.mergeCandidates.get(ev.sessionId) || 0) + 1);
    }
  }

  /** Rewrite a session log with consecutive deltas/tool updates merged; returns true if it shrank. */
  compactSessionLog(sessionId: string, opts: { force?: boolean; minBytes?: number; minMergeEvents?: number } = {}): boolean {
    const file = this.sessionLogPath(sessionId);
    let text: string;
    try {
      const st = fs.statSync(file);
      if (!opts.force) {
        if (st.size < (opts.minBytes ?? 256 * 1024)) return false;
        if ((this.mergeCandidates.get(sessionId) || 0) < (opts.minMergeEvents ?? 200)) return false;
      }
      text = fs.readFileSync(file, "utf8");
    } catch {
      return false;
    }
    this.mergeCandidates.set(sessionId, 0);
    const events: FleetEvent[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        const ev = JSON.parse(line) as FleetEvent;
        if (ev && typeof ev === "object" && typeof ev.seq === "number") events.push(ev);
      } catch {
        // torn or corrupt line: drop it during compaction
      }
    }
    const compacted = compactEvents(events);
    if (compacted.length >= events.length) return false;
    const body = compacted.map((e) => JSON.stringify(e)).join("\n") + "\n";
    const tmp = file + ".compact.tmp";
    fs.writeFileSync(tmp, body);
    fs.renameSync(tmp, file);
    try {
      const st = fs.statSync(file);
      this.logStates.set(sessionId, { size: st.size, mtimeMs: st.mtimeMs });
    } catch {
      this.logStates.set(sessionId, { size: Buffer.byteLength(body), mtimeMs: 0 });
    }
    return true;
  }

  // ---- edit snapshots (for undo/restore) ----
  snapshotsDir(sessionId: string): string {
    return path.join(this.dir, "snapshots", sessionId);
  }

  snapshotPath(sessionId: string, snapshotId: string): string {
    return path.join(this.snapshotsDir(sessionId), snapshotId + ".json");
  }

  saveSnapshot(rec: SnapshotRec): SnapshotRec {
    if (!SAFE_ID.test(rec.sessionId) || !SAFE_ID.test(rec.id)) throw new Error("Invalid snapshot id");
    fs.mkdirSync(this.snapshotsDir(rec.sessionId), { recursive: true });
    const tmp = this.snapshotPath(rec.sessionId, rec.id) + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(rec));
    fs.renameSync(tmp, this.snapshotPath(rec.sessionId, rec.id));
    return rec;
  }

  private normalizeSnapshot(raw: unknown, sessionId: string, snapshotId: string): SnapshotRec | null {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Partial<SnapshotRec> & { before?: string | null; id?: string; sessionId?: string; path?: string };
    if (rec.id !== snapshotId || rec.sessionId !== sessionId || typeof rec.path !== "string") return null;
    let beforeBase64: string | null = typeof rec.beforeBase64 === "string" ? rec.beforeBase64 : null;
    if (beforeBase64 === null && typeof rec.before === "string") {
      beforeBase64 = Buffer.from(rec.before, "utf8").toString("base64");
    } else if (rec.beforeBase64 === null) {
      beforeBase64 = null;
    }
    const normalized: SnapshotRec = {
      id: snapshotId,
      sessionId,
      path: rec.path,
      existed: Boolean(rec.existed),
      beforeBase64,
      size: typeof rec.size === "number" ? rec.size : beforeBase64 ? Buffer.byteLength(beforeBase64, "base64") : 0,
      at: typeof rec.at === "number" ? rec.at : 0,
      ...(typeof rec.turnId === "string" ? { turnId: rec.turnId } : {}),
      ...(typeof rec.toolCallId === "string" ? { toolCallId: rec.toolCallId } : {}),
      ...(typeof rec.kind === "string" ? { kind: rec.kind } : {}),
    };
    return normalized;
  }

  listSnapshots(sessionId: string): SnapshotMeta[] {
    if (!SAFE_ID.test(sessionId)) return [];
    let names: string[] = [];
    try {
      names = fs.readdirSync(this.snapshotsDir(sessionId));
    } catch {
      return [];
    }
    const out: SnapshotMeta[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.snapshotsDir(sessionId), name), "utf8"));
        const rec = this.normalizeSnapshot(raw, sessionId, name.slice(0, -5));
        if (!rec) continue;
        const { beforeBase64: _omit, ...meta } = rec;
        out.push(meta);
      } catch {
        // ignore corrupt snapshot
      }
    }
    return out.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  }

  getSnapshot(sessionId: string, snapshotId: string): SnapshotRec | null {
    if (!SAFE_ID.test(sessionId) || !SAFE_ID.test(snapshotId)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(this.snapshotPath(sessionId, snapshotId), "utf8"));
      return this.normalizeSnapshot(raw, sessionId, snapshotId);
    } catch {
      return null;
    }
  }

  /** Read a session log. By default returns every event so prompts and turns are never dropped on reload. */
  readEvents(sessionId: string, limit = 0): FleetEvent[] {
    const file = this.sessionLogPath(sessionId);
    let st: fs.Stats;
    try {
      st = fs.statSync(file);
    } catch {
      this.eventCache.delete(sessionId);
      return [];
    }
    const cached = this.eventCache.get(sessionId);
    if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) {
      // Refresh recency so the bounded cache keeps frequently read logs.
      this.eventCache.delete(sessionId);
      this.eventCache.set(sessionId, cached);
      return limit > 0 ? cached.events.slice(-limit) : cached.events.slice();
    }
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return [];
    }
    const out: FleetEvent[] = [];
    for (const line of text.split("\n").filter(Boolean)) {
      try {
        out.push(JSON.parse(line) as FleetEvent);
      } catch {
        // ignore torn last line
      }
    }
    this.eventCache.set(sessionId, { size: st.size, mtimeMs: st.mtimeMs, events: out });
    while (this.eventCache.size > 32) {
      const oldest = this.eventCache.keys().next().value;
      if (oldest === undefined) break;
      this.eventCache.delete(oldest);
    }
    return limit > 0 ? out.slice(-limit) : out.slice();
  }

  /** Highest event seq persisted across all session logs, so a restarted engine keeps seq monotonic. */
  maxEventSeq(): number {
    let max = 0;
    const dir = path.join(this.dir, "sessions");
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return 0;
    }
    for (const name of entries) {
      if (!name.endsWith(".jsonl")) continue;
      const file = path.join(dir, name);
      try {
        const st = fs.statSync(file);
        const size = Math.min(st.size, 64 * 1024);
        if (size <= 0) continue;
        const buf = Buffer.alloc(size);
        const fd = fs.openSync(file, "r");
        try {
          fs.readSync(fd, buf, 0, size, st.size - size);
        } finally {
          fs.closeSync(fd);
        }
        const lines = buf.toString("utf8").split("\n").filter(Boolean);
        let parsed = false;
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const ev = JSON.parse(lines[i]) as FleetEvent;
            if (typeof ev.seq === "number" && ev.seq > max) max = ev.seq;
            parsed = true;
            break;
          } catch {
            // torn last line: try the one before it
          }
        }
        if (!parsed) {
          // a single event line can exceed the tail window: scan the whole file
          const all = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
          for (let i = all.length - 1; i >= 0; i--) {
            try {
              const ev = JSON.parse(all[i]) as FleetEvent;
              if (typeof ev.seq === "number" && ev.seq > max) max = ev.seq;
              break;
            } catch {
              // torn last line: try the one before it
            }
          }
        }
      } catch {
        // unreadable log: ignore
      }
    }
    return max;
  }

  /** Stable short id derived from content, used for receipt lookups in tests. */
  stableId(label: string): string {
    return sha256(label).slice(0, 12);
  }
}
