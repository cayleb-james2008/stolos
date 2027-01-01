import fs from "node:fs";
import type { SessionRec } from "../types.ts";
import type { Agent, ModelChoice } from "./agent.ts";
import type { Asks } from "./asks.ts";
import type { Phase } from "./turn.ts";
import type { Shared } from "./shared.ts";
import { serving } from "../box-port.ts";
import { leftOf } from "./left.ts";
import { checkNow } from "./manual.ts";
import { modeName, modeOf } from "./mode.ts";

export type RunState = "idle" | "working" | "waiting" | "checking" | "closing";

/** Which phases may follow which. "waiting" is not a phase: it is any phase with an open card. */
const NEXT: Record<"idle" | Phase, readonly string[]> = {
  idle: ["working", "checking"],
  working: ["checking", "closing", "idle"],
  checking: ["working", "closing", "idle"],
  closing: ["idle"],
};

export const conflict = (message: string) => Object.assign(new Error(message), { status: 409 });

const compactedSessions = new Set<string>();
export function takeCompacted(sessionId: string): boolean {
  return compactedSessions.delete(sessionId);
}

/** The state of one run and everything that happens to it between turns. */
export abstract class Session {
  readonly id: string;
  protected phase: "idle" | Phase = "idle";
  protected shared: Shared;
  protected busy = 0;
  protected manual: AbortController | null = null;
  /** Closing for good: nothing may start or arm a timer any more. */
  protected closed = false;
  /** The check or undo that has the folder now. */
  protected job: Promise<unknown> = Promise.resolve();
  private idleTimer: NodeJS.Timeout | null = null;
  protected abstract agent: Agent;
  protected abstract asks: Asks;
  /** Close whatever still waits or works when a turn ends. */
  protected abstract settle(): void;
  protected abstract forgetCards(): void;

  constructor(shared: Shared, id: string) {
    this.shared = shared;
    this.id = id;
  }

  protected emit = (type: string, data: Record<string, unknown>): void => {
    this.shared.events.emit(this.id, type, data);
  };

  protected rec(): SessionRec {
    const rec = this.shared.store.getSession(this.id);
    if (!rec) throw Object.assign(new Error("Unknown session"), { status: 404 });
    return rec;
  }

  get state(): RunState {
    return this.asks.size > 0 ? "waiting" : this.phase;
  }

  get idle(): boolean {
    return this.phase === "idle" && !this.busy;
  }

  protected move(to: "idle" | Phase): void {
    if (to === this.phase) return;
    if (!NEXT[this.phase].includes(to)) throw new Error("A run cannot go from " + this.phase + " to " + to);
    this.phase = to;
    // What still waits or works belongs to the work that is ending.
    if (to === "closing") this.settle();
    this.syncStatus();
  }

  protected syncStatus(patch: Partial<SessionRec> = {}): void {
    const rec = this.shared.store.getSession(this.id);
    if (!rec) return;
    const status = this.state === "waiting" ? "attention" : this.phase !== "idle" ? "running" : (patch.status ?? (rec.status === "error" ? "error" : "idle"));
    if (status === rec.status && !Object.keys(patch).length) return;
    // The run list is ordered by this and holds still: only his message (the patch says so) and the end of a piece
    // of work move a run up. A new name, mode, thinking or model does not.
    const ended = (rec.status === "running" || rec.status === "attention") && (status === "idle" || status === "error");
    const updated = this.shared.store.updateSession(this.id, { ...patch, status, ...(ended ? { updatedAt: Date.now() } : {}) })!;
    this.emit("session.updated", { session: updated });
  }

  // ---- between turns ----

  /** Work on the fx session between turns (model, compact, rename, attach). */
  private async between<T>(work: () => Promise<T>): Promise<T> {
    if (this.phase !== "idle" || this.busy) throw conflict("The run is busy; try again in a moment.");
    this.busy++;
    this.clearIdle();
    try {
      return await work();
    } finally {
      this.busy--;
      this.scheduleIdle();
    }
  }

  /** Looking at a run starts nothing. */
  async attach() {
    return { ok: true, configOptions: this.agent.offered() };
  }

  /** He started typing: have fx ready when he sends. Nothing is said if it cannot start. */
  warm(): { ok: boolean } {
    if (this.phase === "idle" && !this.busy && !this.closed) void this.agent.ensure().then(() => this.scheduleIdle(), () => {});
    return { ok: true };
  }

  async setConfig(configId: string, value: string) {
    if (configId === "mode") {
      const before = modeOf(this.rec());
      this.shared.store.updateSession(this.id, { mode: value });
      if (this.phase !== "idle" && value !== before) {
        // One line, about what counts: the mode the running work started in and the one he has now.
        const running = this.agent.startedIn ?? before;
        const text = value === running ? "" : modeName(value) + " starts with your next message. What is running now goes on with " + modeName(running) + "; Stop ends it.";
        this.emit("notice", { text, tone: "info", about: "mode" });
      }
      this.agent.modeChanged();
      this.syncStatus({ mode: value });
      return this.agent.offered();
    }
    // One picked already and not taken up yet would undo this one.
    if (configId === "effort" && (!this.free || this.rec().next)) {
      this.keepThinking(value);
      return this.later({ ...this.rec().next, effort: value });
    }
    return this.between(async () => {
      await this.agent.setOption(configId, value);
      if (configId === "effort") {
        this.shared.store.updateSession(this.id, { effort: value });
        this.keepThinking(value);
      }
      return this.agent.offered();
    });
  }

  /** The thinking level he picks goes to the next new run too, when this run has the model he picked last. */
  private keepThinking(effort: string): void {
    const { connection, model, next } = this.rec();
    const mine = { connection: next?.connection ?? connection, model: next?.model ?? model };
    const last = this.shared.store.state.settings?.model;
    if (!mine.connection || !mine.model || (last && (last.connection !== mine.connection || last.model !== mine.model))) return;
    this.shared.store.setDefaultModel({ connection: mine.connection, model: mine.model, effort });
  }

  private get free(): boolean {
    return this.phase === "idle" && !this.busy;
  }

  /** While something runs, a pick waits for his next message, and what runs is left alone. */
  private later(next: NonNullable<SessionRec["next"]>) {
    this.syncStatus({ next });
    return this.agent.offered();
  }

  async setModel(choice: ModelChoice) {
    const why = await this.agent.unusable(choice);
    if (why) throw Object.assign(new Error(why), { status: 400 });
    this.shared.store.setDefaultModel(choice);
    if (!this.free) return { ok: true, configOptions: this.later(choice) };
    return this.between(async () => {
      await this.agent.useModel(choice);
      this.syncStatus({ next: undefined });
      return { ok: true, configOptions: this.agent.offered() };
    });
  }

  /** Takes up what was picked meanwhile, before the engine gets his message. */
  protected async takePick(): Promise<void> {
    const { next, connection, model } = this.rec();
    if (!next) return;
    const choice = { connection: next.connection ?? connection, model: next.model ?? model, effort: next.effort };
    if (choice.connection && choice.model) await this.agent.useModel(choice as ModelChoice);
    else if (next.effort) {
      await this.agent.ensure();
      await this.agent.setOption("effort", next.effort);
      this.shared.store.updateSession(this.id, { effort: next.effort });
    }
    // Not one he picked while this one was taken up.
    if (this.rec().next === next) this.shared.store.updateSession(this.id, { next: undefined });
  }

  get compacted(): boolean {
    return compactedSessions.has(this.id);
  }

  set compacted(value: boolean) {
    if (value) compactedSessions.add(this.id);
    else compactedSessions.delete(this.id);
  }

  /** It takes a while, so the chat says that it began; the next line takes its place, or takes it away. */
  async compact() {
    return this.between(async () => {
      const say = (text: string, more = {}) => this.emit("notice", { text, tone: "info", about: "memory", ...more });
      say("Summing up the chat so it can go on.");
      const res = await this.agent.ensure().then((engine) => engine.compact()).catch((error) => { say(""); throw error; });
      this.compacted = true;
      say("Summed up. It goes on from here.", { summed: true });
      return { ok: true, usage: res?.usage ?? null };
    });
  }

  async rename(title: string): Promise<{ ok: boolean; title: string }> {
    const clean = title.replace(/[\r\n]+/g, " ").trim().slice(0, 200);
    if (!clean) throw Object.assign(new Error("Empty title"), { status: 400 });
    const rec = this.shared.store.updateSession(this.id, { title: clean, titleLocked: true });
    if (!rec) throw new Error("Unknown session");
    this.emit("session.info", { title: clean, updatedAt: rec.updatedAt });
    this.emit("session.updated", { session: rec });
    const engine = this.agent.engine;
    if (engine?.alive && this.idle) {
      // The title stands here even if the engine cannot rename its saved session.
      await this.between(() => engine.rename(clean)).catch(() => {});
    }
    return { ok: true, title: clean };
  }

  async check(command?: string): Promise<{ ok: boolean }> {
    if (this.phase !== "idle" || this.busy) throw conflict("Cannot run a check while the run is busy");
    return this.alone(() => this.checkFiles(command));
  }

  private async checkFiles(command?: string): Promise<{ ok: boolean }> {
    this.clearIdle();
    const abort = (this.manual = new AbortController());
    this.move("checking");
    try {
      const ctx = { project: this.agent.project().path, snapshots: this.shared.snapshots, box: this.agent.box(), emit: this.emit, timeoutMs: this.shared.checkTimeoutMs };
      await checkNow(ctx, this.shared.events.eventsFor(this.id), command, abort.signal);
      return { ok: true };
    } finally {
      this.manual = null;
      this.move("idle");
      this.scheduleIdle();
    }
  }

  protected clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  protected scheduleIdle(): void {
    this.clearIdle();
    if (this.closed || this.shared.idleMs <= 0) return;
    this.idleTimer = setTimeout(() => void this.rest(), this.shared.idleMs);
    this.idleTimer.unref();
  }

  /** A server of this run that he has open would end with the box, so that box stays. */
  private async rest(): Promise<void> {
    const quiet = () => this.idle && !this.asks.size;
    if (quiet() && !(await serving(this.agent.control)) && quiet()) await this.sleep();
    else this.scheduleIdle();
  }

  /** How this run is named to another one in its folder. */
  protected about = () => this.rec().title;

  /** Work on the project's files that begins only with nobody else in them. With `shut` nobody comes in meanwhile. */
  async alone<T>(work: () => Promise<T>, shut = false): Promise<T> {
    const folder = this.agent.project().path;
    const other = this.shared.folders.blocker(folder);
    if (other) throw conflict("\"" + other + "\" is working in this folder. Try again when it has finished.");
    this.busy++;
    const job = (async () => {
      const release = await this.shared.folders.take(folder, this.about, undefined, shut);
      try {
        return await work();
      } finally {
        release?.();
      }
    })();
    this.job = job.catch(() => {});
    try {
      return await job;
    } finally {
      this.busy--;
      const last = this.rec()?.lastStopReason;
      if (last) this.syncStatus({ left: leftOf(this.shared.events.eventsFor(this.id), last) });
    }
  }

  /** Close fx and drop the run's /tmp; the next message resumes the saved session. */
  protected async sleep(): Promise<void> {
    await this.agent.close();
    this.forgetCards();
    fs.rmSync(this.agent.tmp, { recursive: true, force: true });
  }

}
