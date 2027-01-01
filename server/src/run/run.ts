import { oneLine } from "../util.ts";
import type { PromptImage } from "../types.ts";
import { Agent } from "./agent.ts";
import { Asks } from "./asks.ts";
import { Cards, type CardChange } from "./cards.ts";
import type { Helpers } from "./helpers.ts";
import { Outside } from "./outside.ts";
import { Updates } from "./updates.ts";
import { helperNote } from "./to-helper.ts";
import { askPermission, type TurnGrant } from "./permission.ts";
import { Turn, type Block } from "./turn.ts";
import type { Shared } from "./shared.ts";
import { Session, conflict } from "./session.ts";
import { controlOf, otherService } from "./launch.ts";
import { runHelpers, runTools } from "./run-tools.ts";
import { Delivery } from "./delivery.ts";
import { freeElsewhere, switchFallback, workedThisTurn } from "./fallback.ts";
import { asNext, type Again } from "./added.ts";
import { leftOver, retold, unheardIn, untaken } from "./heard.ts";
import { messageBlocks } from "./message.ts";
import { fleetNote } from "./fleet-note.ts";
import { resumeRun } from "./resumed.ts";
import type { ResumeTurn } from "./recover.ts";
import { buildTurnHost, recordCardEvidence, recordRunEvent, sendSteerToEngine } from "./run-host.ts";
import { fireHook } from "./hooks.ts";
import { leftOf } from "./left.ts";
import { headline } from "../../../opencode/gui/parse.ts";

const LATE = "Your last message came too late for this work. It goes along with your next one.";

export class Run extends Session {
  protected agent: Agent;
  protected asks: Asks;
  private helpers: Helpers;
  private updates: Updates;
  private cards: Cards | null = null;
  private outside: Outside | null = null;
  private turn: Turn | null = null;
  private done: Promise<void> = Promise.resolve();
  /** While the engine starts for a message of his. */
  private starting: Promise<unknown> | null = null;
  private grant: TurnGrant = { all: false };
  /** His steering that waits for Fleet's note, in the order he sent it. */
  private telling: Promise<void> = Promise.resolve();
  private delivery: Delivery;

  protected emit = (type: string, data: Record<string, unknown>): void => {
    this.shared.events.emit(this.id, type, data);
    recordRunEvent(this.shared, this.id, type, data, () => this.turn?.markHelper());
  };

  constructor(shared: Shared, id: string) {
    super(shared, id);
    this.asks = new Asks(this.emit, () => this.syncStatus());
    this.helpers = runHelpers(shared, this.emit, () => this.rec(), () => this.agent.engine?.sessionId);
    this.updates = new Updates({
      store: shared.store,
      sessionId: id,
      emit: this.emit,
      cards: () => this.cardsNow(),
      onCard: (change) => this.onCard(change),
      onConfig: (options) => this.agent.setOptions(options),
      onHelperStep: (name, step) => this.helpers.tell(name, step),
      onHelperModel: (name, model) => this.helpers.ranOn(name, model),
      onRefused: (no) => void (this.delivery.refused = no),
      said: () => this.turn?.words[0] ?? "",
    });
    const { serverTools, tools } = runTools({
      shared,
      id,
      emit: this.emit,
      asks: this.asks,
      rec: () => this.rec(),
      agent: () => this.agent,
      outside: () => (this.outside ??= new Outside(this.agent.project().path, this.asks)),
      turn: () => (this.turn?.signal.aborted ? null : this.turn),
      turnId: () => this.turn?.id ?? "",
      grant: () => this.grant,
    });
    this.agent = new Agent(shared, id, {
      emit: this.emit,
      onUpdate: (u) => this.updates.handle(u),
      onPermission: (params) => this.permission(params),
      onExit: () => this.lost(),
      serverTools,
      tools,
    });
    this.delivery = new Delivery(this.agent, shared.steerTimeoutMs, () => !otherService(this.rec()), {
      worked: () => workedThisTurn(this.log),
      switchModel: (tried, line, kind) => switchFallback({ shared, rec: this.rec(), tried, line, kind, use: (choice) => this.agent.useModel(choice), emit: (text) => this.emit("notice", { text, tone: "info" }) }),
    });
  }

  private get log() { return this.shared.events.eventsFor(this.id); }
  private cardsNow(): Cards { return (this.cards ??= new Cards(this.agent.project().path)); }
  private onCard(change: CardChange): void { this.helpers.see(change.tool); recordCardEvidence(this.turn, change); }

  private async permission(params: unknown): Promise<unknown> {
    if (!this.turn || this.turn.signal.aborted) return { outcome: { outcome: "cancelled" } };
    return askPermission(params, this.asks, this.cardsNow(), this.agent.project().path, this.grant, (words) => this.tell(words));
  }

  /** What he answered at a card, for the agent only: the chat has a line about it. */
  private tell(words: string): void {
    const engine = this.agent.engine;
    if (engine?.alive && engine.steering) void engine.steer(words, this.shared.steerTimeoutMs ?? 0).catch(() => {});
    else void this.steer(words).catch(() => {});
  }

  // ---- the turn ----

  async prompt(text: string, images: PromptImage[], more?: Again): Promise<{ turnId: string }> {
    const message = text.trim();
    if (!message && !images.length) throw Object.assign(new Error("Empty prompt"), { status: 400 });
    if (message.length > 256 * 1024) throw Object.assign(new Error("Prompt text too large (max 256 KB)"), { status: 400 });
    if (this.closed) throw conflict("The run was closed.");
    if (this.phase !== "idle") throw conflict(this.manual ? "The check is still running. Stop it, or send this when it is done." : "This run is already working. Send it again to add it to that work.");
    if (this.busy) throw conflict("The run is busy; try again in a moment.");
    this.clearIdle();
    this.agent.project(); // says so when the folder is gone
    const unheard = unheardIn(this.log).filter((words) => words !== message && !more?.carried.includes(words));
    const turn = new Turn(this.host(), message, [...unheard, retold(message, images)]);
    if (unheard.length) turn.added.carry(untaken(this.log));
    this.turn = turn;
    // In a practice run there is nobody to ask, so no card may open; the box holds it in.
    this.grant = { all: Boolean(this.rec().practice) };
    this.delivery.newTurn();
    this.move("working");
    try {
      await (this.starting = this.takePick().then(() => this.agent.ensure()).finally(() => (this.starting = null)));
    } catch (err) {
      this.turn = null;
      this.move("idle");
      this.scheduleIdle();
      throw err;
    }
    if (this.closed) {
      this.turn = null;
      this.move("idle");
      throw conflict("The run was closed.");
    }
    const rec = this.rec();
    const title = !rec.title || rec.title === "Untitled run" ? { title: oneLine(headline(message.replace(/^\/[\w-]+\s+(?=\S)/, "")) || "Image prompt", 60) } : {};
    const note = fleetNote(this.shared, rec, message);
    this.emit("user.message", { text: message, turnId: turn.id, ...(images.length ? { images } : {}), ...more });
    this.emit("turn.started", { turnId: turn.id, at: turn.startedAt });
    const first = !rec.turns; // the record is updated in place
    this.syncStatus({ turns: (rec.turns || 0) + 1, ...title, updatedAt: Date.now(), left: undefined });
    if (first && this.agent.memory) this.emit("memory", this.agent.memory);
    fireHook(() => this.shared.hooks.beforeTurn({ sessionId: this.id, turnId: turn.id, project: this.agent.project().path, prompt: message, rec }));
    this.done = this.finish(turn, () => this.blocks(message, images, unheard, note));
    return { turnId: turn.id };
  }

  private async blocks(message: string, images: PromptImage[], unheard: string[], note: Promise<string> | null): Promise<Block[]> {
    // Starts the engine again when the mode or the files that must be covered changed during a wait.
    await this.agent.ensure();
    return messageBlocks(this.shared, this.agent, this.rec(), message, images, unheard, this.turn?.id ?? "", note);
  }

  /** A turn killed with the app goes on by itself: same turn, same start, all words it never had. */
  resume(info: ResumeTurn): Promise<void> {
    return resumeRun(this as never, info);
  }

  private host() {
    return buildTurnHost({
      shared: this.shared,
      agent: this.agent,
      asks: this.asks,
      delivery: this.delivery,
      rec: () => this.rec(),
      about: this.about,
      grant: () => this.grant,
      log: () => this.log,
      outside: () => this.outside,
      emit: this.emit,
      phase: (phase) => this.move(phase),
      cancel: () => this.cancelFx(),
    });
  }

  private async finish(turn: Turn, first: () => Promise<Block[]>): Promise<void> {
    const outcome = await turn.run(first).catch((err: Error) => ({ stopReason: "error", usage: null, error: String(err.message || err) }));
    await this.delivery.steered();
    // His Stop: what no engine had taken is his next message. Not when the run closes, and never in practice.
    const again = turn.his && !this.closed && !this.rec().practice ? turn.added.waiting : [];
    // Until that message is out they ride along, should the app be killed in between.
    const unheard = [...turn.unheard, ...asNext(again).more.carried.filter((words) => !turn.unheard.includes(words))];
    const left = leftOver(this.log, unheard, outcome.stopReason === "refusal" && this.delivery.refused?.words !== false);
    // After Stop or a failure he writes again anyway; here he would wait for something nobody does.
    if (left.unheard && outcome.stopReason === "end_turn") this.emit("notice", { text: LATE, tone: "warn" });
    this.emit("turn.ended", { turnId: turn.id, ...outcome, ...left, model: this.rec().model, connection: this.rec().connection });
    fireHook(() => this.shared.hooks.afterTurn({ sessionId: this.id, turnId: turn.id, project: this.agent.project().path, prompt: turn.words[0] ?? "", rec: this.rec() }, outcome));
    this.turn = null;
    this.move("closing");
    this.move("idle");
    const failed = outcome.stopReason === "error" || outcome.stopReason === "connection_lost";
    this.syncStatus({ status: failed ? "error" : "idle", lastStopReason: outcome.stopReason, unseen: true, left: leftOf(this.log, outcome.stopReason) });
    try { this.shared.store.compactSessionLog(this.id); } catch { /* only upkeep */ }
    this.scheduleIdle();
    if (again.length && !this.closed) this.sendOn(asNext(again));
  }

  private sendOn({ text, images, more }: ReturnType<typeof asNext>): void {
    void this.prompt(text, images, more).catch((err: Error) => this.emit("notice", { text: "What you added is not sent yet: " + err.message + " It goes along with your next message.", tone: "warn" }));
  }

  private async cancelFx(): Promise<void> {
    this.asks.cancelAll();
    if (await this.delivery.cancel(this.shared.cancelGraceMs)) return;
    this.emit("notice", { text: "The engine did not stop in time, so it was closed. The next message resumes the run.", tone: "warn" });
    await this.agent.close();
  }

  private lost(): void {
    // A free model on a keyed service may move to another free model: let the failed prompt reach Delivery.
    if (freeElsewhere(this.rec()) && this.shared.connections) return;
    // A turn says so in its result; with nothing running it is not worth a word.
    this.turn?.stop("connection_lost");
  }

  protected settle(): void {
    this.asks.cancelAll();
    this.helpers.stopAll();
    for (const tool of this.cards?.failOpen("The turn ended before this step finished.") ?? []) this.emit("tool.update", { tool });
  }

  protected forgetCards(): void {
    this.cards = null;
  }

  /** More words while it works. If the work is over by the time they come, they are his next message. */
  async steer(text: string, images: PromptImage[] = []): Promise<{ ok: boolean }> {
    const message = text.trim();
    if (!message && !images.length) throw Object.assign(new Error("Empty steer"), { status: 400 });
    if (message.length > 64 * 1024) throw Object.assign(new Error("Steer message too large"), { status: 400 });
    // His message comes first in the log, then what he adds to it.
    if (this.starting) await this.starting.catch(() => {});
    const turn = this.turn;
    if (!turn) return this.prompt(message, images).then(() => ({ ok: true }));
    if (turn.signal.aborted || this.phase === "closing") return this.done.then(() => this.steer(message, images));
    const note = fleetNote(this.shared, this.rec(), message);
    const toOne = helperNote(this.log, message);
    turn.words.push(message);
    const id = turn.added.add(message, images);
    this.emit("turn.steered", { text: message, turnId: turn.id, id, ...(images.length ? { images } : {}) });
    this.syncStatus({ updatedAt: Date.now() });
    const typed = this.agent.typed(message);
    const send = (say: string) => sendSteerToEngine(turn, this.agent, this.delivery, this.phase, [typed, say, toOne].filter(Boolean).join("\n\n"), id, images);
    if (note) this.delivery.steers.push((this.telling = Promise.all([note, this.telling]).then(([say]) => send(say))));
    else send("");
    return { ok: true };
  }

  /** A message he added that still waits here goes back to him, and no engine hears of it. */
  takeBack(id: string): { ok: boolean } {
    const word = this.turn?.added.takeBack(id);
    if (!word) throw Object.assign(new Error("It has already gone to the agent."), { status: 409 });
    const at = this.turn!.words.lastIndexOf(word.said);
    if (at >= 0) this.turn!.words.splice(at, 1);
    return { ok: true };
  }

  cancel(): { ok: boolean } {
    this.manual?.abort();
    const turn = this.turn;
    // A Stop is his: after it, a restart must not go on by itself.
    if (turn && !turn.signal.aborted) {
      this.emit("turn.cancelled", { turnId: turn.id });
      turn.his = true;
    }
    turn?.stop();
    return { ok: true };
  }

  answer(askId: string, choice: string, text?: string): { ok: boolean } {
    this.asks.answer(askId, choice, text);
    if (text?.trim()) this.syncStatus({ updatedAt: Date.now() });
    return { ok: true };
  }

  helperSteps(name: string) {
    return this.helpers.steps(name);
  }

  /** Resolves when the turn that is running has ended. */
  get finished(): Promise<void> {
    return this.done;
  }

  get control(): string {
    return this.agent.control;
  }

  /** Stop everything this run started. `forget` also ends fx's saved session. */
  async close(forget = false): Promise<void> {
    this.closed = true;
    this.clearIdle();
    this.manual?.abort();
    this.turn?.stop();
    // Closing fx ends its prompt at once; no need to wait for it to agree.
    await this.agent.close(forget);
    await this.done;
    await this.job;
    await this.sleep();
  }
}
