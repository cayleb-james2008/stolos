import { oneLine } from "../util.ts";
import type { PromptImage } from "../types.ts";
import { preloadPromptFiles } from "../preload.ts";
import { Agent } from "./agent.ts";
import { agentTools } from "./agent-tools.ts";
import { Asks } from "./asks.ts";
import { Cards, commandOf, exitOf, isShell, type CardChange } from "./cards.ts";
import { Helpers } from "./helpers.ts";
import { Outside } from "./outside.ts";
import { Updates } from "./updates.ts";
import { askCheck, askPermission, type TurnGrant } from "./permission.ts";
import { modeOf } from "./mode.ts";
import { Turn, type Block, type TurnHost } from "./turn.ts";
import { looksLikeCheck } from "../checks.ts";
import { pastChecks, refusedCommands } from "./history.ts";
import type { Shared } from "./shared.ts";
import { Session, conflict } from "./session.ts";
import { asSkills } from "./skills.ts";
import { otherService } from "./launch.ts";
import { waitCard } from "./folders.ts";
import { Delivery } from "./delivery.ts";
import { switchFallback, workedThisTurn } from "./fallback.ts";
import { learnedPart, REMINDER } from "./prompt.ts";

export class Run extends Session {
  protected agent: Agent;
  protected asks: Asks;
  private helpers: Helpers;
  private updates: Updates;
  private cards: Cards | null = null;
  private outside: Outside | null = null;
  private turn: Turn | null = null;
  private done: Promise<void> = Promise.resolve();
  private grant: TurnGrant = { all: false };
  private delivery: Delivery;

  constructor(shared: Shared, id: string) {
    super(shared, id);
    this.asks = new Asks(this.emit, () => this.syncStatus());
    this.helpers = new Helpers({
      emit: (helper) => this.emit("helper", helper),
      fxHome: shared.fxHome,
      sessionId: () => this.agent.engine?.sessionId || this.rec().fxSessionId || "",
      watching: shared.watching,
    });
    this.updates = new Updates({
      store: shared.store,
      sessionId: id,
      emit: this.emit,
      cards: () => this.cardsNow(),
      onCard: (change) => this.onCard(change),
      onConfig: (options) => this.agent.setOptions(options),
      onRefused: (line, limit) => {
        this.delivery.refused = { line, limit };
      },
      said: () => this.turn?.words[0] ?? "",
    });
    this.agent = new Agent(shared, id, {
      emit: this.emit,
      onUpdate: (u) => this.updates.handle(u),
      onPermission: (params) => this.permission(params),
      onExit: () => this.lost(),
      tools: agentTools({
        emit: this.emit,
        asks: this.asks,
        turn: () => (this.turn?.signal.aborted ? null : this.turn),
        outside: () => (this.outside ??= new Outside(this.agent.project().path, this.asks)),
        note: () => this.agent.note,
        alone: () => Boolean(shared.store.getSession(id)?.practice),
      }),
    });
    this.delivery = new Delivery(this.agent, shared.steerTimeoutMs, () => !otherService(this.rec()), {
      practice: () => Boolean(this.rec().practice),
      worked: () => workedThisTurn(this.shared.events.eventsFor(this.id)),
      switchModel: (tried, line) => switchFallback({ shared, rec: this.rec(), tried, line, use: (choice) => this.agent.useModel(choice), emit: (text) => this.emit("notice", { text, tone: "info" }) }),
    });
  }

  private cardsNow(): Cards {
    return (this.cards ??= new Cards(this.agent.project().path));
  }

  private onCard({ tool, started, finished, output }: CardChange): void {
    this.helpers.see(tool);
    if (!this.turn || !isShell(tool)) return;
    const command = commandOf(tool);
    if (!command || !looksLikeCheck(command)) return;
    if (started) this.turn.evidence.commandStarted(tool.toolCallId);
    if (finished) {
      const exit = exitOf(tool);
      if (exit !== null) this.turn.evidence.commandFinished(tool.toolCallId, command, exit, output);
    }
  }

  private async permission(params: unknown): Promise<unknown> {
    if (!this.turn || this.turn.signal.aborted) return { outcome: { outcome: "cancelled" } };
    return askPermission(params, this.asks, this.cardsNow(), this.agent.project().path, this.grant, (words) => this.steer(words));
  }

  // ---- the turn ----

  async prompt(text: string, images: PromptImage[]): Promise<{ turnId: string }> {
    const message = text.trim();
    if (!message && !images.length) throw Object.assign(new Error("Empty prompt"), { status: 400 });
    if (message.length > 256 * 1024) throw Object.assign(new Error("Prompt text too large (max 256 KB)"), { status: 400 });
    if (this.phase !== "idle") throw conflict("A turn is already running. Steer or cancel it.");
    if (this.busy) throw conflict("The run is busy; try again in a moment.");
    this.clearIdle();
    const project = this.agent.project();
    const turn = new Turn(this.host(), message);
    this.turn = turn;
    // In a practice run there is nobody to ask, so no card may open; the box holds it in.
    this.grant = { all: Boolean(this.rec().practice) };
    this.delivery.newTurn();
    this.move("working");
    try {
      await this.agent.ensure();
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
    const title = !rec.title || rec.title === "Untitled run" ? { title: oneLine(message.replace(/^\/[\w-]+\s+(?=\S)/, "") || "Image prompt", 60) } : {};
    this.emit("user.message", { text: message, turnId: turn.id, ...(images.length ? { images } : {}) });
    this.emit("turn.started", { turnId: turn.id, at: turn.startedAt });
    const first = !rec.turns; // the record is updated in place
    this.syncStatus({ turns: (rec.turns || 0) + 1, ...title });
    if (first && this.agent.memory) this.emit("memory", this.agent.memory);
    this.done = this.finish(turn, () => this.blocks(project.path, message, images));
    return { turnId: turn.id };
  }

  private async blocks(project: string, message: string, images: PromptImage[]): Promise<Block[]> {
    // Starts fx again when the mode or the files that must be covered changed during a wait.
    await this.agent.ensure();
    const blocks: Block[] = message ? [{ type: "text", text: asSkills(message, this.agent.skills) }] : [];
    const preloaded = message ? preloadPromptFiles(project, message) : null;
    if (preloaded) blocks.push({ type: "text", text: preloaded });
    for (const text of this.beside(message)) blocks.push({ type: "text", text });
    for (const image of images) blocks.push({ type: "image", data: image.data, mimeType: image.mimeType });
    return blocks;
  }

  /** What goes out next to each message: the reminder and the rules as they are now, so a forgotten one is gone
   *  at once. A practice run gets exactly the rules being tried; a coach or a judge gets neither. */
  private beside(message: string): string[] {
    const { projectId, practice } = this.rec();
    if (practice?.bare) return [];
    const rules = learnedPart(practice ? practice.rules : this.shared.learned.textFor(projectId));
    return [...(message ? [REMINDER] : []), ...(rules ? [rules] : [])];
  }

  private host(): TurnHost {
    return {
      project: this.agent.project().path,
      folder: (signal) => this.takeFolder(signal),
      snapshots: this.shared.snapshots,
      box: this.agent.box(),
      agentTmp: this.agent.boxed ? "/tmp" : this.agent.tmp,
      mayRun: async (command) => (modeOf(this.rec()) === "ask" ? askCheck(command, this.asks, this.grant) : null),
      emit: (type, data) => {
        const no = type === "result" ? this.delivery.refused : null;
        this.emit(type, no ? { ...data, line: no.line, reason: no.line, ...(no.limit ? { limit: true } : {}) } : data);
      },
      timeoutMs: this.shared.checkTimeoutMs,
      phase: (phase) => this.move(phase),
      send: (blocks, signal) => this.delivery.send(blocks, signal),
      cancel: () => this.cancelFx(),
      outsideCount: () => this.outside?.count ?? 0,
      earlierChecks: () => pastChecks(this.shared.events.eventsFor(this.id)),
      refused: (thisTurn) => {
        const log = this.shared.events.eventsFor(this.id);
        return refusedCommands(thisTurn ? log.slice(log.findLastIndex((e) => e.type === "turn.started") + 1) : log);
      },
    };
  }

  /** He often has several runs in one project, so a run that would have to wait offers not to. */
  private async takeFolder(signal: AbortSignal) {
    const { folders } = this.shared;
    const folder = this.agent.project().path;
    const other = folders.blocker(folder);
    if (!other) return folders.take(folder, this.about, signal);
    const [now, over] = [new AbortController(), new AbortController()];
    void this.asks.ask(waitCard(other), over.signal).then((a) => a.choice === "now" && now.abort());
    const release = await folders.take(folder, this.about, signal, now.signal);
    over.abort();
    return release;
  }

  private async finish(turn: Turn, first: () => Promise<Block[]>): Promise<void> {
    const outcome = await turn.run(first).catch((err: Error) => ({ stopReason: "error", usage: null, error: String(err.message || err) }));
    this.emit("turn.ended", { turnId: turn.id, ...outcome });
    this.turn = null;
    this.delivery.steers = [];
    this.move("closing");
    this.move("idle");
    const failed = outcome.stopReason === "error" || outcome.stopReason === "connection_lost";
    this.syncStatus({ status: failed ? "error" : "idle", lastStopReason: outcome.stopReason });
    try {
      this.shared.store.compactSessionLog(this.id);
    } catch {
      // only upkeep
    }
    this.scheduleIdle();
  }

  private async cancelFx(): Promise<void> {
    this.asks.cancelAll();
    if (await this.delivery.cancel(this.shared.cancelGraceMs)) return;
    this.emit("notice", { text: "The engine did not stop in time, so it was closed. The next message resumes the run.", tone: "warn" });
    await this.agent.close();
  }

  private lost(): void {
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

  steer(text: string): { ok: boolean } {
    const message = text.trim();
    if (!message) throw Object.assign(new Error("Empty steer"), { status: 400 });
    if (message.length > 64 * 1024) throw Object.assign(new Error("Steer message too large"), { status: 400 });
    const turn = this.turn;
    if (!turn || turn.signal.aborted || this.phase === "closing") throw conflict("No running turn to steer");
    turn.words.push(message);
    this.emit("turn.steered", { text: message, turnId: turn.id });
    const engine = this.agent.engine;
    const sent = asSkills(message, this.agent.skills);
    if (!turn.begun || this.phase !== "working" || !engine?.alive || !engine.steering) {
      turn.queue(sent);
    } else {
      this.delivery.steers.push(
        engine.steer(sent, 0).then(
          (how) => {
            if (how === "dropped") this.emit("notice", { text: "Your message was dropped because the work was stopped.", tone: "warn" });
          },
          // fx's turn ended before it took the message: it goes out as the next prompt.
          () => {
            if (this.turn === turn && this.phase !== "closing") turn.queue(sent);
            else if (!turn.signal.aborted) this.emit("notice", { text: "Your message did not reach the work before it ended. Send it again.", tone: "warn" });
          },
        ),
      );
    }
    return { ok: true };
  }

  cancel(): { ok: boolean } {
    this.manual?.abort();
    this.turn?.stop();
    return { ok: true };
  }

  answer(askId: string, choice: string, text?: string): { ok: boolean } {
    this.asks.answer(askId, choice, text);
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
