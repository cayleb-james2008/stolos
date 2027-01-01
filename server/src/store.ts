import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensurePrivateDir, expandHome, isSecretWorkspaceRoot, uid } from "./util.ts";
import type { FleetEvent, ProjectRec, SessionRec, State, ToolUse } from "./types.ts";
import { EMPTY_STATE, nameFor } from "./store-schema.ts";
import { EventLog, compactEvents, type AppendResult, type LogStatus } from "./store-events.ts";
import { StateSaver, loadStateFile } from "./store-state.ts";

export { compactEvents };
export type { AppendResult, LogStatus };

export class Store {
  readonly dir: string;
  readonly statePath: string;
  state: State = structuredClone(EMPTY_STATE);
  private saver: StateSaver;
  private logs: EventLog;

  constructor(dir?: string) {
    this.dir = dir || process.env.FLEET_IDE_DATA || path.join(os.homedir(), ".local", "share", "fleet-ide");
    this.statePath = path.join(this.dir, "state.json");
    this.logs = new EventLog(this.dir);
    this.saver = new StateSaver(this.statePath, () => this.state);
    ensurePrivateDir(this.dir);
  }

  load(): void {
    this.state = loadStateFile(this.statePath);
    // A run marked running stays so until recovery settles it (recover.ts), so it shows as working meanwhile.
    this.saver.reset();
  }

  saveNow(): void {
    this.saver.saveNow();
  }

  scheduleSave(): void {
    this.saver.schedule();
  }

  set(settings: NonNullable<State["settings"]>): void {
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

  /** He is told when a run finishes or asks, unless he switched it off. */
  notifyOn(): boolean {
    return this.state.settings?.notify !== false;
  }

  setNotify(on: boolean): void {
    this.set({ notify: on });
  }

  /** Prompt-to-pro-output intake is on unless switched off. */
  intakeOn(): boolean {
    return this.state.settings?.intake !== false;
  }

  setIntake(on: boolean): void {
    this.set({ intake: on });
  }

  /** Code-Mode MCP gateway is on unless switched off. */
  codeModeOn(): boolean {
    return this.state.settings?.codeMode !== false;
  }

  setCodeMode(on: boolean): void {
    this.set({ codeMode: on });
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
      if (!fs.statSync(abs).isDirectory()) throw Object.assign(new Error("Path is not a folder: " + abs), { status: 400 });
      real = fs.realpathSync(abs);
    } catch (err: any) {
      if (err?.status) throw err;
      throw Object.assign(new Error("Folder does not exist: " + abs), { status: 400 });
    }
    if (isSecretWorkspaceRoot(abs) || isSecretWorkspaceRoot(real)) {
      throw Object.assign(new Error("Secret folders cannot be opened as a project"), { status: 400 });
    }
    const allowedRoots = [os.homedir(), os.tmpdir(), this.dir].map((r) => {
      try { return fs.realpathSync(r); } catch { return path.resolve(r); }
    });
    if (!allowedRoots.some((root) => real === root || real.startsWith(root + path.sep))) {
      throw Object.assign(new Error("The project's folder must be inside your home folder"), { status: 400 });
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

  /** The whole row, in the place of the one before. */
  putSession(rec: SessionRec): SessionRec {
    const at = this.state.sessions.findIndex((s) => s.id === rec.id);
    if (at < 0) return this.addSession(rec);
    this.state.sessions[at] = rec;
    this.scheduleSave();
    return rec;
  }

  /** Only the row: what it is about is somewhere else and stays. */
  dropSession(id: string): void {
    this.state.sessions = this.state.sessions.filter((s) => s.id !== id);
    this.scheduleSave();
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
