import os from "node:os";
import path from "node:path";
import fs from "node:fs";
import type { Store } from "../store.ts";
import type { FleetEvent, SessionRec } from "../types.ts";
import { uid } from "../util.ts";
import { APP_VERSION } from "../version.ts";
import { boxStatus } from "../box.ts";
import { openPort } from "../box-port.ts";
import { Shells } from "./shells.ts";
import type { Snapshots } from "../snapshots.ts";
import { forgetFolder } from "../claude/folder.ts";
import { pickDefaultModel, type Connections } from "../connections.ts";
import { normalizePromptImages } from "../tools.ts";
import { listSkills } from "../fleet.ts";
import { vaultFolder, vaultSettings } from "../vault-path.ts";
import { Events } from "./events.ts";
import { Run } from "./run.ts";
import { conflict } from "./session.ts";
import type { ModelChoice } from "./agent.ts";
import { isMode } from "./mode.ts";
import { resolveFxPath, fxReady, fxVersion } from "./fx.ts";
import { changes, diff, undo, type Trees } from "./changes.ts";
import { forgetPictures } from "./pictures.ts";
import { dropEmpty } from "./empty.ts";
import { Learned } from "../practice/learned.ts";
import { clearPractice } from "../practice/leftovers.ts";
import type { Shared } from "./shared.ts";
import type { RunHooks } from "./hooks.ts";
import { buildShared, startRecovery, type RunsOptions } from "./options.ts";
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
  /** His terminals, one for each run that has one. */
  readonly shells: Shells;
  /** Recovery of the previous process's open turns; settles before a turn starts. The app answers while it runs. */
  readonly recovered: Promise<void>;
  private recovering = true;
  get servers(): Shared["servers"] { return this.shared.servers; }
  get hooks(): RunHooks { return this.shared.hooks; }
  registerHooks(partial: Partial<RunHooks>): void { Object.assign(this.shared.hooks, partial); }
  /** Practice listens: he sent something, or everything is about to close. */
  onAsked: () => void = () => {};
  beforeDispose: () => Promise<void> = async () => {};

  constructor(opts: RunsOptions) {
    this.store = opts.store;
    this.connections = opts.connections ?? null;
    this.fxPath = opts.fxPath || resolveFxPath();
    this.events = new Events(this.store);
    this.learned = new Learned(this.store.dir);
    this.shells = new Shells(this.store.dir);
    this.learned.projectDir = (id) => this.store.getProject(id)?.path ?? null;
    this.shared = buildShared(opts, this.fxPath, this.events, this.learned, () => this.watchers > 0);
    clearPractice(this.store, this.shared.snapshots);
    dropEmpty(this.store);
    this.recovered = startRecovery(
      this.shared,
      (info) => this.run(info.sessionId).resume(info),
      () => (this.recovering = false),
    );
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
      settings: {
        ...vaultSettings(this.store.state.settings?.vaultPath),
        model: this.store.state.settings?.model ?? null,
        practice: this.store.practiceOn(), notify: this.store.notifyOn(),
        intake: this.store.intakeOn(),
        codeMode: this.store.codeModeOn(),
      },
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
    const rec = this.rec(sessionId);
    const project = this.store.getProject(rec.projectId);
    if (!project) throw notFound("Unknown project");
    return project.path;
  }

  async create(projectId: string) {
    if (!this.store.getProject(projectId)) throw notFound("Unknown project");
    const now = Date.now();
    // Before he has picked a model fx uses its own. The last run that did says which, so the screen can name it.
    const own = this.store.state.sessions.findLast((s) => s.model && !s.connection);
    let model: Partial<SessionRec> | undefined = this.store.state.settings?.model ?? (own && { model: own.model, provider: own.provider });
    if (!model && this.connections) {
      try {
        const picked = pickDefaultModel(await this.connections.list());
        if (picked) model = picked;
      } catch { /* fall back to fx default */ }
    }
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

  async steer(id: string, text: string, rawImages: unknown = []) {
    // In the order he sent them.
    await this.recovered;
    this.onAsked();
    return this.run(id).steer(text, normalizePromptImages(rawImages));
  }

  takeBack(id: string, add: string) { return this.run(id).takeBack(add); }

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

  /** He has it in front of him now. That moves it nowhere in the list. */
  seen(id: string) {
    if (this.store.getSession(id)?.unseen) {
      const session = this.store.updateSession(id, { unseen: false })!;
      this.events.emit(id, "session.updated", { session });
    }
    return { ok: true };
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
    const terminal = this.shells.control(id);
    return { port: await openPort(terminal ? [this.run(id).control, terminal] : [this.run(id).control], port) };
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
    return run.alone(() => undo(this.trees(id), turnId, file), true);
  }

  async close(id: string): Promise<void> {
    await this.runs.get(id)?.close();
    this.runs.delete(id);
  }

  async remove(id: string): Promise<boolean> {
    const run = this.runs.get(id);
    const hidden = this.store.getSession(id)?.hidden;
    this.shells.stop(id);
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
    this.shells.dispose();
    await Promise.allSettled([...this.runs.values()].map((run) => run.close()));
    this.runs.clear();
    this.events.close();
    this.shared.listener.close();
    this.store.saveNow();
  }
}
