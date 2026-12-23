import fs from "node:fs";
import { boxStatus, type BoxSpec } from "../box.ts";
import { forgetPorts } from "../box-port.ts";
import { claudeEngine } from "../claude/launch.ts";
import type { ConfigOption, SessionRec } from "../types.ts";
import type { Engine } from "./engine.ts";
import { handover } from "./handover.ts";
import { hostOf, keptForSession } from "../picker-search.ts";
import { boxOf, controlOf, engineOf, fxEngine, otherService, serviceOf } from "./launch.ts";
import { freshLogin } from "./login.ts";
import { modeOf, modeOption } from "./mode.ts";
import { asSkills, skillAccess } from "./skills.ts";
import { expandCommand } from "../commands.ts";
import type { DoorTools } from "./door.ts";
import type { ServerTools } from "./server-tools.ts";
import type { Loaded } from "../memory.ts";
import { systemPrompt } from "./prompt.ts";
import { LookWatch } from "./look.ts";
import { folderGone } from "./reason.ts";
import type { Shared } from "./shared.ts";

export type ModelChoice = { connection: string; model: string; effort?: string };

export type AgentHandlers = {
  emit: (type: string, data: Record<string, unknown>) => void;
  onUpdate: (update: any) => void;
  onPermission: (params: any) => Promise<unknown>;
  onExit: () => void;
  tools: DoorTools;
  serverTools: ServerTools;
};

/** The engine of one run, fx or Claude Code, and everything it is started with. */
export class Agent {
  engine: Engine | null = null;
  configOptions: ConfigOption[] = [];
  /** What of his memory and skills the running fx was given. */
  memory: (Loaded & { skills: number }) | null = null;
  /** His note on this project, where the agent may add a line. */
  note: string | null = null;
  private skills = new Map<string, string>();
  private starting: Promise<Engine> | null = null;
  private launched = "";
  private token = "";
  private warnedNoBox = false;
  private shared: Shared;
  private sessionId: string;
  private handlers: AgentHandlers;
  private look: LookWatch | null = null;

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
    return [modeOf(this.rec()), this.boxed, otherService(this.rec()), engineOf(this.rec())].join("|");
  }

  /** A running engine in the run's current mode; restarts and resumes it when the mode changed. */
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
    const kind = engineOf(rec);
    const servers = await this.handlers.serverTools.offered();
    const system = await systemPrompt({ boxed, given: kind === "claude", project, notesOf: about, sessionId: rec.id, store: this.shared.store, vaultPath: this.shared.store.getVaultPath(), servers });
    const look = new LookWatch(this.shared.lookMs, (text) => this.handlers.emit("notice", { text, tone: "warn" }));
    const skills = skillAccess(project.path);
    this.memory = { ...system.memory.loaded, skills: skills.names.size };
    this.note = practice ? null : system.memory.note;
    this.skills = skills.names;
    const tools = system.memory.canNote ? this.handlers.tools : { ...this.handlers.tools, note: undefined };
    this.token = this.shared.listener.register(rec.id, tools, () => serviceOf(this.rec()));
    const setup = {
      rec, project: project.path, boxed, permission, skills, token: this.token,
      prompt: system.text, servers,
      on: {
        update: (u: any) => (look.see(u), this.handlers.onUpdate(u)),
        permission: this.handlers.onPermission,
        exit: () => {
          forgetPorts(this.control);
          this.handlers.onExit();
        },
      },
    } as const;
    const engine: Engine = kind === "claude" ? await claudeEngine(this.shared, setup) : await fxEngine(this.shared, setup);
    this.engine = engine;
    this.look?.end();
    this.look = look;
    if (!practice) look.attach(engine);
    // pasta makes a fresh one; only the run's own engine owns this socket.
    fs.rmSync(this.control, { force: true });
    // Neither engine can open what the other has saved.
    const saved = (rec.savedBy ?? "fx") === kind ? rec.fxSessionId : null;
    const started = await engine.start(saved);
    this.shared.store.updateSession(rec.id, { fxSessionId: started.sessionId, savedBy: kind === "claude" ? "claude" : undefined });
    // Its conversation was lost, or another engine had it. Kept with the run: the app may go away before he sends anything.
    if (started.resumeLost || (rec.fxSessionId && !saved)) this.shared.store.updateSession(rec.id, { untold: true });
    if (this.launchKey() !== key) return this.start();
    this.launched = key;
    // Its first turn is under way: nothing was said to it yet that could be lost.
    if (started.resumeLost && rec.lastStopReason) {
      this.handlers.emit("notice", { text: "The engine could not resume the earlier conversation, so it goes on from a summary of it.", tone: "warn" });
    }
    this.setOptions(started.configOptions);
    const picked = this.picked();
    // Claude Code was started on his choice; a resumed fx comes back with the model it had.
    if (picked && kind === "fx") await this.restoreModel(engine, picked);
    return engine;
  }

  /** For an engine that knows nothing of this run yet: what was said and done. `all`: also in the turn that runs now;
   *  otherwise that request follows by itself. */
  story(all: boolean, turnId = ""): string | null {
    const rec = this.rec();
    if (!rec.untold) return null;
    const log = this.shared.events.eventsFor(this.sessionId);
    const used = all ? log : log.slice(0, Math.max(0, log.findLastIndex((e) => e.type === "user.message")));
    let kept = "";
    if (!rec.practice) {
      try {
        kept = keptForSession(used, hostOf(this.shared, rec.projectId, this.project().path, this.sessionId, turnId));
      } catch {
        kept = "";
      }
    }
    return handover(used, kept);
  }

  /** The engine has had a message, and the story with it. */
  told(): void {
    if (this.shared.store.getSession(this.sessionId)?.untold) this.shared.store.updateSession(this.sessionId, { untold: undefined });
  }

  /** His message as the engine wants it: to fx a skill is `$name`, Claude Code takes `/name` as he types it. */
  typed(message: string): string {
    const command = expandCommand(message, (name) => this.skills.has(name));
    if (command !== message) return command;
    return engineOf(this.rec()) === "claude" ? message : asSkills(message, this.skills);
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
    this.look?.end();
    const engine = this.engine;
    this.engine = null;
    if (this.token) this.shared.listener.forget(this.token);
    this.token = "";
    await engine?.close(forget);
    await this.handlers.serverTools.close();
    forgetPorts(this.control);
    if (engine) fs.rmSync(this.control, { force: true });
  }
}
