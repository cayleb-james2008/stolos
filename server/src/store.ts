import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expandHome, sha256, uid } from "./util.ts";
import type { FleetEvent, ProjectRec, SessionRec, State } from "./types.ts";

const EMPTY: State = { version: 1, projects: [], sessions: [] };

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
    const tmp = this.statePath + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.statePath);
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
    if (!ev.sessionId) return;
    const file = this.sessionLogPath(ev.sessionId);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const line = JSON.stringify(ev) + "\n";
    try {
      const st = fs.statSync(file);
      if (st.size > 0) {
        const fd = fs.openSync(file, "r");
        const last = Buffer.alloc(1);
        try {
          fs.readSync(fd, last, 0, 1, st.size - 1);
        } finally {
          fs.closeSync(fd);
        }
        // A crash can leave a torn last line without a newline; terminate it before appending.
        if (last[0] !== 10) {
          fs.appendFileSync(file, "\n" + line);
          return;
        }
      }
    } catch {
      // new log file
    }
    fs.appendFileSync(file, line);
  }

  /** Read a session log. By default returns every event so prompts and turns are never dropped on reload. */
  readEvents(sessionId: string, limit = 0): FleetEvent[] {
    const file = this.sessionLogPath(sessionId);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      return [];
    }
    const lines = text.split("\n").filter(Boolean);
    const selected = limit > 0 ? lines.slice(-limit) : lines;
    const out: FleetEvent[] = [];
    for (const line of selected) {
      try {
        out.push(JSON.parse(line) as FleetEvent);
      } catch {
        // ignore torn last line
      }
    }
    return out;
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
