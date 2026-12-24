import { oneLine } from "../util.ts";
import type { PromptImage } from "../types.ts";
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
import { controlOf, otherService, serviceOf } from "./launch.ts";
import { openPort } from "../box-port.ts";
import { ServerTools } from "./server-tools.ts";
import { announcePictures } from "./pictures.ts";
import { Delivery } from "./delivery.ts";
import { switchFallback, workedThisTurn } from "./fallback.ts";
import { leftOver, retold, unheardIn } from "./heard.ts";
import { messageBlocks } from "./message.ts";
import { resumeRun } from "./resumed.ts";
import type { ResumeTurn } from "./recover.ts";
import { logEnded, logOpened } from "../picker-log.ts";
import { hostOf, searchForRun } from "../picker-search.ts";
import { rememberTurn, reviewRequest } from "./crew.ts";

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
  private delivery: Delivery;

  protected emit = (type: string, data: Record<string, unknown>): void => {
    this.shared.events.emit(this.id, type, data);
    const dir = (this.shared.store as Shared["store"] | undefined)?.dir;
    if (!dir) return;
    try {
      if (type === "tool.call") logOpened(dir, this.id, data.tool);
      else if (type === "helper") {
        this.turn?.markHelper();
        logOpened(dir, this.id, data.helper, String((data.helper as any)?.agent ?? (data.helper as any)?.name ?? ""));
      }
      else if (type === "result") {
        logEnded(dir, { sessionId: this.id, turnId: String(data.turnId ?? ""), word: String(data.word ?? ""), line: typeof data.line === "string" ? data.line : undefined });
        const rec = this.shared.store.getSession(this.id);
        if (rec && !rec.practice) this.shared.learned.result(this.id, data.word === "VERIFIED" || data.word === "ANSWERED");
      }
      else if (type === "turn.ended") logEnded(dir, { sessionId: this.id, turnId: String(data.turnId ?? ""), word: "", stopReason: String(data.stopReason ?? "") });
    } catch {
      // the picker log must never break a run
    }
  };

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
      onHelperStep: (name, step) => this.helpers.tell(name, step),
      onRefused: (no) => void (this.delivery.refused = no),
      said: () => this.turn?.words[0] ?? "",
    });
    const serverTools = new ServerTools({
      servers: shared.servers,
      asks: this.asks,
      turn: () => (this.turn?.signal.aborted ? null : this.turn),
      mode: () => modeOf(this.rec()),
      grant: () => this.grant,
      alone: () => Boolean(shared.store.getSession(id)?.practice),
      outside: (port) => openPort(controlOf(shared, id), port),
      keep: (server, tool, answer) => announcePictures(this.emit, shared.store.dir, id, server, tool, answer),
    });
    this.agent = new Agent(shared, id, {
      emit: this.emit,
      onUpdate: (u) => this.updates.handle(u),
      onPermission: (params) => this.permission(params),
      onExit: () => this.lost(),
      serverTools,
      tools: {
        ...agentTools({
          emit: this.emit,
          asks: this.asks,
          turn: () => (this.turn?.signal.aborted ? null : this.turn),
          outside: () => (this.outside ??= new Outside(this.agent.project().path, this.asks)),
          note: () => this.agent.note,
          alone: () => Boolean(shared.store.getSession(id)?.practice),
          ...(shared.store.getSession(id)?.practice
            ? {}
            : { search: (query: string) => searchForRun(query, hostOf(this.shared, this.rec().projectId, this.agent.project().path, id, this.turn?.id ?? "")) }),
        }),
        server: (name) => serverTools.served(name),
      },
    });
    this.delivery = new Delivery(this.agent, shared.steerTimeoutMs, () => !otherService(this.rec()), {
      worked: () => workedThisTurn(this.log),
      switchModel: (tried, line, kind) => switchFallback({ shared, rec: this.rec(), tried, line, kind, use: (choice) => this.agent.useModel(choice), emit: (text) => this.emit("notice", { text, tone: "info" }) }),
    });
  }

  private get log() {
    return this.shared.events.eventsFor(this.id);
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
    return askPermission(params, this.asks, this.cardsNow(), this.agent.project().path, this.grant, (words) => void this.steer(words).catch(() => {}));
  }

  // ---- the turn ----

  async prompt(text: string, images: PromptImage[]): Promise<{ turnId: string }> {
    const message = text.trim();
    if (!message && !images.length) throw Object.assign(new Error("Empty prompt"), { status: 400 });
    if (message.length > 256 * 1024) throw Object.assign(new Error("Prompt text too large (max 256 KB)"), { status: 400 });
    if (this.closed) throw conflict("The run was closed.");
    if (this.phase !== "idle") throw conflict(this.manual ? "The check is still running. Stop it, or send this when it is done." : "This run is already working. Send it again to add it to that work.");
    if (this.busy) throw conflict("The run is busy; try again in a moment.");
    this.clearIdle();
    this.agent.project(); // says so when the folder is gone
    const unheard = unheardIn(this.log).filter((words) => words !== message);
    const turn = new Turn(this.host(), message, [...unheard, retold(message, images)]);
    this.turn = turn;
    // In a practice run there is nobody to ask, so no card may open; the box holds it in.
    this.grant = { all: Boolean(this.rec().practice) };
    this.delivery.newTurn();
    this.move("working");
    try {
      await (this.starting = this.agent.ensure().finally(() => (this.starting = null)));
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
    this.done = this.finish(turn, () => this.blocks(message, images, unheard));
    return { turnId: turn.id };
  }

  private async blocks(message: string, images: PromptImage[], unheard: string[]): Promise<Block[]> {
    // Starts the engine again when the mode or the files that must be covered changed during a wait.
    await this.agent.ensure();
    return messageBlocks(this.shared, this.agent, this.rec(), message, images, unheard, this.turn?.id ?? "");
  }

  /** A turn killed with the app goes on by itself: same turn, same start, all words it never had. */
  resume(info: ResumeTurn): Promise<void> {
    return resumeRun(this as never, info);
  }

  private host(): TurnHost {
    return {
      project: this.agent.project().path,
      folder: (signal) => this.shared.folders.takeOrAsk(this.agent.project().path, this.about, signal, this.asks),
      snapshots: this.shared.snapshots,
      box: this.agent.box(),
      agentTmp: this.agent.boxed ? "/tmp" : this.agent.tmp,
      mayRun: async (command) => (modeOf(this.rec()) === "ask" ? askCheck(command, this.asks, this.grant) : null),
      emit: (type, data) => {
        const no = type === "result" ? this.delivery.refused : null;
        this.emit(type, no ? { ...data, line: no.line, reason: no.line, ...(no.limit ? { limit: true } : {}) } : data);
      },
      timeoutMs: this.shared.checkTimeoutMs,
      nudge: (text) => {
        const engine = this.agent.engine;
        if (engine?.alive && engine.steering) void engine.steer(text, 0).catch(() => {});
      },
      phase: (phase) => this.move(phase),
      send: (blocks, signal, left) => this.delivery.send(blocks, signal, left),
      had: () => this.delivery.had,
      cancel: () => this.cancelFx(),
      outsideCount: () => this.outside?.count ?? 0,
      review: (files) => (this.rec().practice ? null : reviewRequest(files, this.shared.store.dir)),
      remember: (run) => {
        if (!this.rec().practice) rememberTurn(this.shared.store.dir, run);
      },
      earlierChecks: () => pastChecks(this.log),
      refused: (thisTurn) => refusedCommands(thisTurn ? this.log.slice(this.log.findLastIndex((e) => e.type === "turn.started") + 1) : this.log),
    };
  }

  private async finish(turn: Turn, first: () => Promise<Block[]>): Promise<void> {
    const outcome = await turn.run(first).catch((err: Error) => ({ stopReason: "error", usage: null, error: String(err.message || err) }));
    await this.delivery.steered();
    const left = leftOver(this.log, turn.unheard, outcome.stopReason === "refusal" && this.delivery.refused?.words !== false);
    // After Stop or a failure he writes again anyway; here he would wait for something nobody does.
    if (left.unheard && outcome.stopReason === "end_turn") this.emit("notice", { text: LATE, tone: "warn" });
    this.emit("turn.ended", { turnId: turn.id, ...outcome, ...left });
    this.turn = null;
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
    // A free model on a keyed service may move to another free model: let the failed prompt reach Delivery.
    const rec = this.rec();
    const connection = serviceOf(rec);
    const free = Boolean(rec.model && (connection === "opencode-go" ? /(-|:)free$/.test(rec.model) : connection === "openrouter" && rec.model.endsWith(":free")));
    if (free && this.shared.connections) return;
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
  async steer(text: string): Promise<{ ok: boolean }> {
    const message = text.trim();
    if (!message) throw Object.assign(new Error("Empty steer"), { status: 400 });
    if (message.length > 64 * 1024) throw Object.assign(new Error("Steer message too large"), { status: 400 });
    // His message comes first in the log, then what he adds to it.
    if (this.starting) await this.starting.catch(() => {});
    const turn = this.turn;
    if (!turn) return this.prompt(message, []).then(() => ({ ok: true }));
    if (turn.signal.aborted || this.phase === "closing") return this.done.then(() => this.steer(message));
    turn.words.push(message);
    this.emit("turn.steered", { text: message, turnId: turn.id });
    const engine = this.agent.engine;
    const sent = this.agent.typed(message);
    if (!turn.begun || this.phase !== "working" || !engine?.alive || !engine.steering) {
      turn.queue(sent);
    } else {
      this.delivery.steers.push(
        engine.steer(sent, 0).then(
          (how) => (how === "dropped" ? turn.queue(sent) : turn.taken(sent)),
          // The engine's turn ended before it took the message: it goes out as the next prompt.
          () => turn.queue(sent),
        ),
      );
    }
    return { ok: true };
  }

  cancel(): { ok: boolean } {
    this.manual?.abort();
    const turn = this.turn;
    // A Stop is his: after it, a restart must not go on by itself.
    if (turn && !turn.signal.aborted) this.emit("turn.cancelled", { turnId: turn.id });
    turn?.stop();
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
