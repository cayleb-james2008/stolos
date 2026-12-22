import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensurePrivateDir, expandHome, isSecretWorkspaceRoot, uid, writePrivateFileSync } from "./util.ts";
import type { FleetEvent, ProjectRec, SessionRec, State, ToolUse } from "./types.ts";
import { EMPTY_STATE, isValidState, nameFor } from "./store-schema.ts";
import { EventLog, compactEvents, type AppendResult, type LogStatus } from "./store-events.ts";

export { compactEvents };
export type { AppendResult, LogStatus };

const SAVE_DEBOUNCE_MS = 120;
const SAVE_RETRY_MAX_MS = 2000;

export class Store {
  readonly dir: string;
  readonly statePath: string;
  state: State = structuredClone(EMPTY_STATE);
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private dirty = false;
  private saveRetryMs = SAVE_DEBOUNCE_MS;
  private logs: EventLog;

  constructor(dir?: string) {
    this.dir = dir || process.env.FLEET_IDE_DATA || path.join(os.homedir(), ".local", "share", "fleet-ide");
    this.statePath = path.join(this.dir, "state.json");
    this.logs = new EventLog(this.dir);
    ensurePrivateDir(this.dir);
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
    } catch (err) {
      // Only a missing state file means empty state. A permission or I/O error must stop
      // startup so an empty state cannot be saved over the owner's existing file.
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      text = null;
    }
    this.state = structuredClone(EMPTY_STATE);
    if (text !== null) {
      try {
        const raw: unknown = JSON.parse(text);
        if (isValidState(raw)) {
          // Never load a workspace root that is equal to or inside a secret directory, including
          // one that now resolves there through a symlink. Drop such projects and their sessions
          // from memory without touching user files; the state file is left for the owner.
          const projects = raw.projects.filter((p) => !isSecretWorkspaceRoot(p.path));
          const projectIds = new Set(projects.map((p) => p.id));
          const sessions = raw.sessions.filter((s) => projectIds.has(s.projectId) || s.noProject === true);
          this.state = {
            version: 1,
            projects,
            sessions,
            ...(raw.settings ? { settings: { ...raw.settings } } : {}),
          };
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
    this.dirty = false;
    this.saveRetryMs = SAVE_DEBOUNCE_MS;
  }

  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.dirty = true;
    try {
      const tmp = this.statePath + ".tmp";
      writePrivateFileSync(tmp, JSON.stringify(this.state, null, 2));
      fs.renameSync(tmp, this.statePath);
      try {
        fs.chmodSync(this.statePath, 0o600);
      } catch {
        // The temp file was 0600; chmod is a best-effort safeguard.
      }
      this.dirty = false;
      this.saveRetryMs = SAVE_DEBOUNCE_MS;
    } catch (err) {
      // A transient fs error (disk full, read-only data dir) must not kill the daemon from the
      // save timer; in-memory state stays dirty and retries with bounded backoff.
      console.error("[fleet-ide] state save failed: " + String((err as Error).message || err));
      this.scheduleRetry();
    }
  }

  private scheduleRetry(): void {
    if (!this.dirty || this.saveTimer) return;
    const delay = this.saveRetryMs;
    this.saveRetryMs = Math.min(this.saveRetryMs * 2, SAVE_RETRY_MAX_MS);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, delay);
    this.saveTimer.unref?.();
  }

  scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer) return;
    this.saveRetryMs = SAVE_DEBOUNCE_MS;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, SAVE_DEBOUNCE_MS);
    this.saveTimer.unref?.();
  }

  private set(settings: NonNullable<State["settings"]>): void {
    this.state.settings = { ...this.state.settings, ...settings };
    this.scheduleSave();
  }

  setVaultPath(vaultPath: string): void {
    this.set({ vaultPath });
  }

  getVaultPath(): string | undefined {
    return this.state.settings?.vaultPath;
  }

  /** Practice is on unless he switched it off. */
  practiceOn(): boolean {
    return this.state.settings?.practice !== false;
  }

  setPractice(on: boolean): void {
    this.set({ practice: on });
  }

  setDefaultModel(model: { connection: string; model: string; effort?: string }): void {
    this.set({ model });
  }

  /** What he said about one of his tool servers; undefined when he has not. */
  toolUse(name: string): ToolUse | undefined {
    return this.state.settings?.tools?.[name];
  }

  setToolUse(name: string, use: ToolUse): void {
    this.set({ tools: { ...this.state.settings?.tools, [name]: use } });
  }

  listProjects(hidden = false): ProjectRec[] {
    return this.state.projects.filter((p) => !p.noProject && (hidden || !p.hidden) && !isSecretWorkspaceRoot(p.path)).sort((a, b) => a.addedAt - b.addedAt);
  }

  getProject(id: string): ProjectRec | undefined {
    const rec = this.state.projects.find((p) => p.id === id);
    return rec && !isSecretWorkspaceRoot(rec.path) ? rec : undefined;
  }

  /** The real path of a folder that may be a project. */
  projectFolder(folder: string): string {
    const abs = path.resolve(expandHome(folder.trim()));
    let real = abs;
    try {
      if (!fs.statSync(abs).isDirectory()) throw new Error("not a directory");
      real = fs.realpathSync(abs);
    } catch {
      throw new Error("Folder does not exist: " + abs);
    }
    if (isSecretWorkspaceRoot(abs) || isSecretWorkspaceRoot(real)) {
      throw Object.assign(new Error("Secret folders cannot be opened as a workspace"), { status: 400 });
    }
    return real;
  }

  addProject(folder: string): ProjectRec {
    const real = this.projectFolder(folder);
    const existing = this.state.projects.find((p) => p.path === real);
    if (existing) return existing;
    const rec: ProjectRec = { id: uid("prj"), path: real, name: nameFor(real), addedAt: Date.now() };
    this.state.projects.push(rec);
    this.scheduleSave();
    return rec;
  }

  /** The empty folder of a run that has no project. It is not in the project list. */
  addNoProject(folder: string): ProjectRec {
    const real = this.projectFolder(folder);
    const rec: ProjectRec = { id: uid("prj"), path: real, name: "No project", addedAt: Date.now(), noProject: true };
    this.state.projects.push(rec);
    this.scheduleSave();
    return rec;
  }

  /** A practice copy. It is listed nowhere unless asked for. */
  addHiddenProject(folder: string): ProjectRec {
    const rec = this.addProject(folder);
    rec.hidden = true;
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

  listSessions(projectId?: string, hidden = false): SessionRec[] {
    const mine = projectId ? this.state.sessions.filter((s) => s.projectId === projectId) : this.state.sessions;
    const all = hidden ? mine : mine.filter((s) => !s.hidden);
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
    const gone = this.state.sessions.find((s) => s.id === id);
    this.state.sessions = this.state.sessions.filter((s) => s.id !== id);
    if (this.state.sessions.length !== before) {
      for (const file of [this.sessionLogPath(id), this.fxLogPath(id)]) {
        try {
          fs.unlinkSync(file);
        } catch {
          // the log may not exist
        }
      }
      this.logs.forget(id);
      // Older versions kept per-run undo copies here.
      if (/^[A-Za-z0-9_-]+$/.test(id)) {
        for (const folder of ["snapshots", "undo"]) fs.rmSync(path.join(this.dir, folder, id), { recursive: true, force: true });
      }
      // The last run of a scratch folder takes the folder with it.
      if (gone?.noProject && !this.state.sessions.some((s) => s.projectId === gone.projectId)) {
        const project = this.state.projects.find((p) => p.id === gone.projectId && p.noProject);
        if (project) {
          const root = path.join(this.dir, "no-project");
          this.state.projects = this.state.projects.filter((p) => p.id !== project.id);
          if (project.path.startsWith(root + path.sep)) {
            try {
              fs.rmSync(project.path, { recursive: true, force: true });
            } catch {
              // the folder may already be gone
            }
          }
        }
      }
      this.scheduleSave();
      return true;
    }
    return false;
  }

  // ---- per-session event log ----
  sessionLogPath(sessionId: string): string {
    return this.logs.sessionLogPath(sessionId);
  }

  fxLogPath(sessionId: string): string {
    return path.join(this.dir, "logs", "fx-" + sessionId + ".log");
  }

  appendEvent(ev: FleetEvent): AppendResult {
    return this.logs.appendEvent(ev);
  }

  /** Current append failure state (incomplete/droppedEvents/error), cleared by a successful append. */
  logStatus(): LogStatus {
    return this.logs.logStatus();
  }

  /** Rewrite a session log with consecutive deltas/tool updates merged; returns true if it shrank. */
  compactSessionLog(sessionId: string, opts: { force?: boolean; minBytes?: number; minMergeEvents?: number } = {}): boolean {
    return this.logs.compactSessionLog(sessionId, opts);
  }

  /** Read a session log. By default returns every event so prompts and turns are never dropped on reload. */
  readEvents(sessionId: string, limit = 0): FleetEvent[] {
    return this.logs.readEvents(sessionId, limit);
  }

  /** Read the cached compacted log used by paging and replay. */
  readCompactedEvents(sessionId: string): FleetEvent[] {
    return this.logs.readCompactedEvents(sessionId);
  }

  /** Highest event seq persisted across all session logs, so a restarted engine keeps seq monotonic. */
  maxEventSeq(): number {
    return this.logs.maxEventSeq();
  }

}
