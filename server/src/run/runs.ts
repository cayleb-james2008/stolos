import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Store } from "../store.ts";
import type { FleetEvent, SessionRec } from "../types.ts";
import { uid } from "../util.ts";
import { APP_VERSION } from "../version.ts";
import { boxStatus } from "../box.ts";
import { openPort } from "../box-port.ts";
import { Snapshots } from "../snapshots.ts";
import { forgetFolder } from "../claude/folder.ts";
import type { Connections } from "../connections.ts";
import { normalizePromptImages } from "../tools.ts";
import { listSkills } from "../fleet.ts";
import { keepLesson } from "../memory.ts";
import { vaultFolder, vaultSettings } from "../vault-path.ts";
import { Events } from "./events.ts";
import { Listener } from "./listener.ts";
import { Folders } from "./folders.ts";
import { Run } from "./run.ts";
import { conflict } from "./session.ts";
import type { ModelChoice } from "./agent.ts";
import { isMode } from "./mode.ts";
import { writeProfiles } from "./prompt.ts";
import { resolveFxPath, fxReady, fxVersion } from "./fx.ts";
import { changes, diff, undo, type Trees } from "./changes.ts";
import { recover } from "./recover.ts";
import { forgetPictures } from "./pictures.ts";
import { Learned } from "../practice/learned.ts";
import { ToolServers } from "../tool-servers/servers.ts";
import { clearPractice } from "../practice/leftovers.ts";
import type { Shared } from "./shared.ts";
import { setting, type RunsOptions } from "./options.ts";
import { endRunChildren } from "./run-children.ts";

export type { RunsOptions };

const notFound = (message: string) => Object.assign(new Error(message), { status: 404 });
/** Everything the HTTP server can ask about runs. */
export class Runs {
  readonly store: Store;
  readonly events: Events;
  readonly fxPath: string;
  readonly connections: Connections | null;
  private shared: Shared;
  private runs = new Map<string, Run>();
  private version: string | null = process.env.FLEET_IDE_FX_VERSION || null;
  private watchers = 0;
  private closed = false;
  readonly learned: Learned;
  /** Recovery of the previous process's open turns; settles before a turn starts. The app answers while it runs. */
  readonly recovered: Promise<void>;
  private recovering = true;
  get servers(): Shared["servers"] { return this.shared.servers; }
  /** Practice listens: he sent something, or everything is about to close. */
  onAsked: () => void = () => {};
  beforeDispose: () => Promise<void> = async () => {};

  constructor(opts: RunsOptions) {
    this.store = opts.store;
    this.connections = opts.connections ?? null;
    this.fxPath = opts.fxPath || resolveFxPath();
    this.events = new Events(this.store);
    const connections = this.connections;
    const tell = (runId: string) => (text: string) => void this.events.emit(runId, "notice", { text, tone: "warn" });
    const listener = new Listener(connections && ((req, res, at) => connections.proxy(req, res, { ...at, tell: tell(at.runId) })));
    this.learned = new Learned(this.store.dir);
    this.learned.projectDir = (id) => this.store.getProject(id)?.path ?? null;
    this.shared = {
      learned: this.learned,
      servers: new ToolServers(this.store),
      store: this.store,
      events: this.events,
      snapshots: new Snapshots(this.store.dir),
      listener,
      connections,
      fxPath: this.fxPath,
      fxHome: opts.fxHome || path.join(os.homedir(), ".fx"),
      folders: new Folders(),
      profiles: writeProfiles(this.store.dir),
      chatgptAuth: opts.chatgptAuth ?? path.join(opts.fxHome || path.join(os.homedir(), ".fx"), "chatgpt-auth.json"),
      idleMs: setting(opts.idleMs, "FLEET_IDE_IDLE_MS", 10 * 60_000),
      cancelGraceMs: setting(opts.cancelGraceMs, "FLEET_IDE_CANCEL_GRACE_MS", 15_000),
      steerTimeoutMs: setting(opts.steerTimeoutMs, "FLEET_IDE_STEER_TIMEOUT_MS", 15_000),
      lookMs: setting(opts.lookMs, "FLEET_IDE_LOOK_MS", 60_000),
      checkTimeoutMs: opts.checkTimeoutMs ?? 180_000,
      watching: () => this.watchers > 0,
    };
    clearPractice(this.store, this.shared.snapshots);
    this.recovered = recover(this.store, this.events, this.shared.snapshots, (projectId) => this.learned.exams.trees(projectId))
      .then(async (resumes) => {
        for (const info of resumes) await this.run(info.sessionId).resume(info).catch(() => {});
      })
      .catch((err) => {
        console.error("[fleet-ide] recovery failed:", String((err as Error)?.message || err));
        // Nothing may stay marked as working when recovery did not settle it.
        for (const s of this.store.listSessions(undefined, true)) {
          if (s.status !== "running" && s.status !== "attention") continue;
          const updated = this.store.updateSession(s.id, { status: "idle", updatedAt: Date.now() });
          if (updated) this.events.emit(s.id, "session.updated", { session: updated });
        }
      })
      .finally(() => (this.recovering = false));
    if (!this.version) void fxVersion(this.fxPath).then((v) => (this.version = v));
  }

  subscribe(fn: (ev: FleetEvent) => void): () => void {
    this.watchers++;
    const off = this.events.subscribe(fn);
    return () => {
      if (off()) this.watchers--;
    };
  }

  fx() {
    return { path: this.fxPath, version: this.version, ready: fxReady(this.fxPath) };
  }

  core() {
    const file = process.env.STOLOS_CORE || path.resolve(import.meta.dirname, "../../../core/build/stolos-core");
    return { path: file, exists: fs.existsSync(file) };
  }

  state() {
    return {
      app: { name: "fleet-ide", version: APP_VERSION },
      projects: this.store.listProjects(),
      sessions: this.store.listSessions(),
      settings: { ...vaultSettings(this.store.state.settings?.vaultPath), model: this.store.state.settings?.model ?? null, practice: this.store.practiceOn() },
      skills: listSkills(),
      core: this.core(),
      box: boxStatus(),
      fx: this.fx(),
      home: os.homedir(),
      dataDir: this.store.dir,
      logs: this.store.logStatus(),
    };
  }

  private rec(id: string): SessionRec {
    const rec = this.store.getSession(id);
    if (!rec) throw notFound("Unknown session");
    return rec;
  }

  private run(id: string): Run {
    if (this.closed) throw Object.assign(new Error("Stolos is shutting down"), { status: 503 });
    this.rec(id);
    let run = this.runs.get(id);
    if (!run) this.runs.set(id, (run = new Run(this.shared, id)));
    return run;
  }

  private project(sessionId: string): string {
    const project = this.store.getProject(this.rec(sessionId).projectId);
    if (!project) throw notFound("Unknown project");
    return project.path;
  }

  async create(projectId: string) {
    if (!this.store.getProject(projectId)) throw notFound("Unknown project");
    const now = Date.now();
    // Before he has picked a model fx uses its own. The last run that did says which, so the screen can name it.
    const own = this.store.state.sessions.findLast((s) => s.model && !s.connection);
    const model = this.store.state.settings?.model ?? (own && { model: own.model, provider: own.provider });
    const rec: SessionRec = { id: uid("ses"), projectId, fxSessionId: null, title: "Untitled run", createdAt: now, updatedAt: now, status: "idle", mode: "auto", turns: 0, ...model };
    this.store.addSession(rec);
    const run = this.run(rec.id);
    const { configOptions } = await run.attach();
    const session = this.rec(rec.id);
    this.events.emit(rec.id, "session.created", { session, configOptions });
    return { session, configOptions };
  }

  /** A run of his is working or waiting for him, or recovery still holds a run from before the restart. */
  get working(): boolean {
    return this.recovering || [...this.runs].some(([id, run]) => !run.idle && !this.store.getSession(id)?.hidden);
  }

  get snapshots(): Snapshots {
    return this.shared.snapshots;
  }

  /** One message to a practice run, until its turn is over. Not counted as him asking. */
  async rehearse(id: string, text: string): Promise<void> {
    const run = this.run(id);
    await run.prompt(text, []);
    await run.finished;
  }

  async prompt(id: string, text: string, rawImages: unknown = []) {
    await this.recovered;
    this.onAsked();
    return this.run(id).prompt(String(text ?? ""), normalizePromptImages(rawImages));
  }

  async steer(id: string, text: string) {
    // In the order he sent them.
    await this.recovered;
    this.onAsked();
    return this.run(id).steer(text);
  }

  cancel(id: string) {
    this.rec(id);
    return this.runs.get(id)?.cancel() ?? { ok: true };
  }

  answer(id: string, askId: string, choice: string, text?: string) {
    return this.run(id).answer(askId, choice, text);
  }

  async setConfig(id: string, configId: string, value: string) {
    if (configId === "mode" && !isMode(value)) throw Object.assign(new Error("Unknown permission mode"), { status: 400 });
    return this.run(id).setConfig(configId, value);
  }

  async setModel(id: string, choice: ModelChoice) {
    return this.run(id).setModel(choice);
  }

  async compact(id: string) {
    this.onAsked();
    return this.run(id).compact();
  }

  async rename(id: string, title: string) {
    return this.run(id).rename(title);
  }

  warm(id: string) {
    this.onAsked();
    return this.run(id).warm();
  }

  async attach(id: string) {
    return this.run(id).attach();
  }

  async check(id: string, command?: string) {
    this.onAsked();
    return this.run(id).check(command);
  }

  helperSteps(id: string, name: string) {
    return { steps: this.run(id).helperSteps(name) };
  }

  async openPort(id: string, port: number) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Object.assign(new Error("Bad port"), { status: 400 });
    return { port: await openPort(this.run(id).control, port) };
  }

  private trees(id: string): Trees {
    return { events: this.events, snapshots: this.shared.snapshots, sessionId: id, project: this.project(id) };
  }

  async changes(id: string, turn: string) {
    return changes(this.trees(id), turn);
  }

  async diff(id: string, turn: string, file: string) {
    return diff(this.trees(id), turn, file);
  }

  async undo(id: string, turnId: string, file?: string) {
    this.onAsked();
    const run = this.run(id);
    if (!run.idle) throw conflict("Wait for the run to finish before undoing.");
    return run.alone(() => undo(this.trees(id), turnId, file));
  }

  /** A line of this run he wants every agent of his to start with. */
  async keep(id: string, note: string) {
    this.rec(id);
    await keepLesson(note, vaultFolder(this.store.getVaultPath()));
    this.events.emit(id, "noted", { text: note, kept: true });
    return { ok: true };
  }

  async close(id: string): Promise<void> {
    await this.runs.get(id)?.close();
    this.runs.delete(id);
  }

  async remove(id: string): Promise<boolean> {
    const run = this.runs.get(id);
    const hidden = this.store.getSession(id)?.hidden;
    await Promise.all([run?.close(true), endRunChildren(id)]);
    this.runs.delete(id);
    forgetFolder(this.store.dir, id); forgetPictures(this.store.dir, id);
    const ok = this.store.removeSession(id);
    if (ok && !hidden) this.learned.dropSession(id);
    if (ok && !hidden) this.events.broadcast("session.removed", { id }, id);
    return ok;
  }

  async dispose(): Promise<void> {
    if (this.closed) return;
    await this.beforeDispose();
    await this.recovered.catch(() => {});
    this.closed = true;
    await Promise.allSettled([...this.runs.values()].map((run) => run.close()));
    this.runs.clear();
    this.events.close();
    this.shared.listener.close();
    this.store.saveNow();
  }
}
