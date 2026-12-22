import fs from "node:fs";
import { boxStatus, type BoxSpec } from "../box.ts";
import { forgetPorts } from "../box-port.ts";
import type { ConfigOption, SessionRec } from "../types.ts";
import { Engine } from "./engine.ts";
import { INSIDE_PORT } from "./listener.ts";
import { boxOf, controlOf, engineBox, otherService, ownSettings, serviceOf } from "./launch.ts";
import { freshLogin } from "./login.ts";
import { modeOf, modeOption } from "./mode.ts";
import { skillAccess } from "./skills.ts";
import type { DoorTools } from "./door.ts";
import type { Loaded } from "../memory.ts";
import { systemPrompt } from "./prompt.ts";
import { folderGone } from "./reason.ts";
import type { Shared } from "./shared.ts";

export type ModelChoice = { connection: string; model: string; effort?: string };

export type AgentHandlers = {
  emit: (type: string, data: Record<string, unknown>) => void;
  onUpdate: (update: any) => void;
  onPermission: (params: any) => Promise<unknown>;
  onExit: () => void;
  tools: DoorTools;
};

/** The fx process of one run and everything it is started with. */
export class Agent {
  engine: Engine | null = null;
  configOptions: ConfigOption[] = [];
  /** What of his memory and skills the running fx was given. */
  memory: (Loaded & { skills: number }) | null = null;
  /** His note on this project, where the agent may add a line. */
  note: string | null = null;
  skills = new Set<string>();
  private starting: Promise<Engine> | null = null;
  private launched = "";
  private token = "";
  private warnedNoBox = false;
  private shared: Shared;
  private sessionId: string;
  private handlers: AgentHandlers;

  constructor(shared: Shared, sessionId: string, handlers: AgentHandlers) {
    this.shared = shared;
    this.sessionId = sessionId;
    this.handlers = handlers;
  }

  private rec(): SessionRec {
    const rec = this.shared.store.getSession(this.sessionId);
    if (!rec) throw Object.assign(new Error("Unknown session"), { status: 404 });
    return rec;
  }

  project() {
    const project = this.shared.store.getProject(this.rec().projectId);
    if (!project) throw new Error("Unknown project for this run");
    try {
      return { ...project, path: fs.realpathSync(project.path) };
    } catch {
      throw Object.assign(new Error(folderGone(project.path)), { status: 409 });
    }
  }

  get boxed(): boolean {
    return modeOf(this.rec()) !== "full-access" && boxStatus().ready;
  }

  /** The box of this run, for checks. */
  box(): BoxSpec {
    return boxOf(this.shared, this.rec(), this.project().path);
  }

  get tmp(): string {
    // Not through project(): a run whose folder is gone must still close.
    return boxOf(this.shared, this.rec(), "").tmp;
  }

  get control(): string {
    return controlOf(this.shared, this.sessionId);
  }

  private launchKey(): string {
    // Another service means other settings and no ChatGPT sign-in, so fx starts again.
    return modeOf(this.rec()) + "|" + this.boxed + "|" + otherService(this.rec());
  }

  /** A running fx in the run's current mode; restarts and resumes it when the mode changed. */
  async ensure(): Promise<Engine> {
    if (this.starting) return this.starting;
    if (this.engine?.alive && this.launched === this.launchKey() && !this.engine.stale) return this.engine;
    this.starting = this.start().finally(() => (this.starting = null));
    return this.starting;
  }

  private async start(): Promise<Engine> {
    await this.drop();
    // One reading for the whole start: he may pick something else meanwhile.
    const rec = { ...this.rec() };
    const key = this.launchKey();
    // A login that cannot be renewed is reported on the turn that needs it.
    if (!otherService(rec)) await this.login().catch(() => {});
    const boxed = this.boxed;
    const mode = modeOf(rec);
    if (!boxed && mode !== "full-access" && !this.warnedNoBox) {
      this.warnedNoBox = true;
      this.handlers.emit("notice", { text: "The sealed box cannot start on this computer (" + boxStatus().missing.join("; ") + "), so Stolos will ask before each edit and command.", tone: "warn" });
    }
    const permission = mode === "ask" || (mode === "auto" && !boxed) ? "ask" : "full-access";
    const project = this.project();
    const practice = rec.practice;
    // Practice gets the notes of the project it practises for.
    const about = practice && this.shared.store.getProject(practice.memoryOf);
    // Built first so an unreadable vault fails before anything is started.
    const system = await systemPrompt({ boxed, project, notesOf: about, sessionId: rec.id, store: this.shared.store, vaultPath: this.shared.store.getVaultPath() });
    const skills = skillAccess(project.path);
    this.memory = { ...system.memory.loaded, skills: skills.names.size };
    this.note = practice ? null : system.memory.note;
    this.skills = skills.names;
    const tools = system.memory.canNote ? this.handlers.tools : { ...this.handlers.tools, note: undefined };
    this.token = this.shared.listener.register(rec.id, tools, () => serviceOf(this.rec()));
    const port = await this.shared.listener.ready();
    const door = {
      type: "http",
      name: "stolos",
      url: `http://127.0.0.1:${boxed ? INSIDE_PORT : port}/door/${rec.id}`,
      headers: [{ name: "Authorization", value: "Bearer " + this.token }],
    };
    const engine = new Engine({
      fxPath: this.shared.fxPath,
      box: boxed ? await engineBox(this.shared, rec, project.path, this.token, skills) : null,
      unboxed: boxed ? undefined : await ownSettings(this.shared, rec, this.token, skills),
      permission,
      model: rec.connection && rec.model ? this.shared.connections?.fxModel(rec.connection, rec.model) : undefined,
      cwd: project.path,
      logFile: this.shared.store.fxLogPath(rec.id),
      systemPrompt: system.blocks,
      mcpServers: [door],
      onUpdate: this.handlers.onUpdate,
      onPermission: this.handlers.onPermission,
      onExit: () => {
        forgetPorts(this.control);
        this.handlers.onExit();
      },
    });
    this.engine = engine;
    // pasta makes a fresh one; only the run's main fx owns this socket.
    fs.rmSync(this.control, { force: true });
    const started = await engine.start(rec.fxSessionId);
    this.shared.store.updateSession(rec.id, { fxSessionId: started.sessionId });
    if (this.launchKey() !== key) return this.start();
    this.launched = key;
    // Its first turn is under way: nothing was said to it yet that could be lost.
    if (started.resumeLost && rec.lastStopReason) {
      this.handlers.emit("notice", { text: "The engine could not resume the previous context; started a fresh context for this run.", tone: "warn" });
    }
    this.setOptions(started.configOptions);
    const picked = this.picked();
    if (picked) await this.restoreModel(engine, picked);
    return engine;
  }

  /** What he chose for this run; null when that was left to fx. */
  private picked(): ModelChoice | null {
    const { connection, model, effort } = this.rec();
    return connection && model ? { connection, model, effort } : null;
  }

  /** fx's options, with the mode replaced by Stolos' own. */
  setOptions(options: ConfigOption[]): void {
    const rec = this.rec();
    const value = (id: string) => options.find((o) => o.id === id)?.currentValue;
    const patch: Partial<SessionRec> = {};
    // A starting fx is still being told his choice, so what it reports must not replace it.
    if (!this.starting || !this.picked()) {
      if (value("model")) patch.model = value("model");
      if (value("provider")) patch.provider = value("provider");
    }
    if (Object.keys(patch).length) this.shared.store.updateSession(rec.id, patch);
    this.configOptions = [
      ...options.filter((o) => o.id !== "mode"),
      modeOption(this.rec()),
    ];
    this.handlers.emit("config", { configOptions: this.configOptions });
  }

  /** The pickers' options. Before fx runs, the screen reads model and effort from the run itself. */
  offered(): ConfigOption[] {
    return this.engine?.alive ? this.configOptions : [modeOption(this.rec())];
  }

  modeChanged(): void {
    this.configOptions = [...this.configOptions.filter((o) => o.id !== "mode"), modeOption(this.rec())];
    this.handlers.emit("config", { configOptions: this.offered() });
  }

  login(force = false): Promise<void> {
    return freshLogin(this.shared.chatgptAuth, this.shared.fxPath, force);
  }

  async setOption(configId: string, value: string): Promise<void> {
    // Without fx the choice only has to be remembered.
    if (!this.engine?.alive) return;
    const engine = await this.ensure();
    const next = await engine.setOption(configId, value);
    const options = next ?? this.configOptions.map((o) => (o.id === configId ? { ...o, currentValue: value } : o));
    this.setOptions(options as ConfigOption[]);
  }

  /** Why this choice cannot be used now, in plain words, or null. */
  async unusable(choice: ModelChoice): Promise<string | null> {
    const connections = this.shared.connections;
    if (!connections) return "Model connections are not available.";
    const info = (await connections.list()).find((c) => c.id === choice.connection);
    if (!info) return "Unknown model service.";
    if (info.state !== "ready") return info.name + " is not ready" + (info.note ? ": " + info.note : ".");
    return null;
  }

  /** Switch the model; a change of service restarts fx first. The record is left as it was on failure. */
  async useModel(choice: ModelChoice): Promise<void> {
    const before = this.rec();
    const old = { connection: before.connection, model: before.model, provider: before.provider, effort: before.effort };
    this.shared.store.updateSession(this.sessionId, { connection: choice.connection, model: choice.model, effort: choice.effort ?? before.effort });
    if (!this.engine?.alive) return this.handlers.emit("config", { configOptions: this.offered() });
    try {
      const running = this.engine;
      const engine = await this.ensure();
      // A fresh fx already took the choice from the record.
      if (engine !== running) return;
      const target = this.shared.connections!.fxModel(choice.connection, choice.model);
      await this.setOption("provider", target.provider);
      await this.setOption("model", target.model);
      if (choice.effort) await this.setOption("effort", choice.effort);
    } catch (err) {
      this.shared.store.updateSession(this.sessionId, old);
      throw err;
    }
  }

  private async restoreModel(engine: Engine, choice: ModelChoice): Promise<void> {
    if (!this.shared.connections) return;
    try {
      const why = await this.unusable(choice);
      if (why) throw new Error(why);
      const target = this.shared.connections.fxModel(choice.connection, choice.model);
      let options = await engine.setOption("provider", target.provider);
      options = (await engine.setOption("model", target.model)) ?? options;
      if (choice.effort) options = (await engine.setOption("effort", choice.effort)) ?? options;
      if (options) this.setOptions(options as ConfigOption[]);
    } catch (err) {
      this.handlers.emit("notice", { text: "Could not use " + choice.model + ". " + String((err as Error).message || err) + " Pick another model.", tone: "warn" });
    }
  }

  async close(forget = false): Promise<void> {
    // An fx that is still starting would otherwise appear after this and stay.
    await this.starting?.catch(() => {});
    await this.drop(forget);
  }

  private async drop(forget = false): Promise<void> {
    const engine = this.engine;
    this.engine = null;
    if (this.token) this.shared.listener.forget(this.token);
    this.token = "";
    await engine?.close(forget);
    forgetPorts(this.control);
  }
}
