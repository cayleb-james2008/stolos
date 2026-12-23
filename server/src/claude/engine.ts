// One `claude -p` serving one run: his own Claude Code, started by Stolos and spoken to over its two streams.
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import path from "node:path";
import { boxCommand, guardGit, prepareBox, type BoxSpec } from "../box.ts";
import type { Engine, Started } from "../run/engine.ts";
import { endRunChildren } from "../run/run-children.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { notOnPlan } from "./account.ts";
import { hasTalk, longOutput, type ClaudeFolder } from "./folder.ts";
import { ClaudeStream } from "./stream.ts";
import { callUpdate, textOf } from "./tools.ts";
import { ClaudeWire, toContent } from "./wire.ts";

export type ClaudeOptions = {
  program: string;
  args: string[];
  cwd: string;
  /** The run this engine belongs to: its programs carry this name in their environment. */
  runId?: string;
  /** null runs it on the computer itself ("Whole computer", or no box available). */
  box: BoxSpec | null;
  /** Its whole environment when there is no box. */
  env: NodeJS.ProcessEnv;
  folder: ClaudeFolder;
  logFile: string;
  /** Whether the run still needs a name. */
  unnamed: boolean;
  onUpdate: (update: any) => void;
  onPermission: (params: any) => Promise<any>;
  onExit: () => void;
  /** Something about his plan's allowance has changed. */
  onSpent: () => void;
};

type Message = { state: "sent" | "queued" | "taken" | "done"; took?: (how: "absorbed" | "dropped") => void; lost?: () => void };
type Turn = { resolve: (value: { stopReason: string; usage: unknown }) => void; reject: (err: Error) => void; messages: Map<string, Message>; result: any; stopping: boolean; last?: NodeJS.Timeout };

const COMPACT_MS = 180_000;
/** How long a message may go unanswered once Claude rests. */
const LAST_MS = 3000;
const STOPS: Record<string, string> = { max_tokens: "max_tokens", refusal: "refusal" };

export class ClaudeEngine implements Engine {
  private opts: ClaudeOptions;
  private wire: ClaudeWire | null = null;
  private stream: ClaudeStream;
  private turn: Turn | null = null;
  private closed = false;
  private measured = false;
  /** While a conversation is summed up: what went wrong with it, else empty. */
  private summing: string | null = null;
  private unguard: () => void = () => {};
  private isStale: () => boolean = () => false;
  sessionId = "";
  readonly steering = true;

  constructor(opts: ClaudeOptions) {
    this.opts = opts;
    this.stream = new ClaudeStream({ project: opts.cwd, emit: opts.onUpdate, kept: (file) => longOutput(opts.folder, file) });
  }

  get alive(): boolean {
    return Boolean(this.wire && !this.wire.exited && !this.closed);
  }

  get stale(): boolean {
    return this.isStale();
  }

  async start(resume: string | null): Promise<Started> {
    if (resume && hasTalk(this.opts.folder, resume)) {
      try {
        return await this.open(["--resume", resume], resume, false);
      } catch (err) {
        if (!/no conversation found/i.test(String((err as Error).message))) throw err;
      }
    }
    const id = randomUUID();
    return this.open(["--session-id", id], id, Boolean(resume));
  }

  private async open(session: string[], id: string, resumeLost: boolean): Promise<Started> {
    const o = this.opts;
    ensurePrivateDir(path.dirname(o.logFile));
    writePrivateFileSync(o.logFile, "", "a");
    let command = o.program;
    let args = [...o.args, ...session];
    if (o.box) {
      await prepareBox(o.box.project, o.box.reads);
      const boxed = boxCommand(o.box, [o.program, ...args]);
      ({ command, args } = boxed);
      this.isStale = boxed.isStale;
    }
    if (this.closed) throw new Error("The run was closed");
    this.unguard();
    if (o.box) this.unguard = guardGit(o.box.project);
    const wire = new ClaudeWire({ command, args, cwd: o.cwd, env: o.env });
    this.wire = wire;
    let said = "";
    wire.onLog = (text) => {
      said = (said + text).slice(-600);
      try {
        appendPrivateFileSync(o.logFile, text);
      } catch {
        // diagnostics only
      }
    };
    wire.onMessage = (msg) => this.take(msg);
    wire.onAsked = (request) => this.asked(request);
    wire.onExit = () => {
      if (this.wire !== wire) return;
      this.unguard();
      const turn = this.end();
      for (const m of turn?.messages.values() ?? []) if (m.state === "sent" || m.state === "queued") m.lost?.();
      turn?.reject(new Error("Claude Code stopped unexpectedly"));
      if (!this.closed && this.sessionId) o.onExit();
    };
    try {
      const why = notOnPlan((await wire.ask({ subtype: "initialize" })).account);
      if (why) throw new Error(why);
    } catch (err) {
      await wire.close();
      this.unguard();
      // Its own words say why; "exited (code 1)" alone helps nobody.
      const why = said.trim().split("\n").pop();
      if (why) (err as Error).message += ": " + why;
      throw err;
    }
    this.sessionId = id;
    return { sessionId: id, configOptions: [], steering: true, resumeLost };
  }

  /** Whether Claude may do something, asked only in "Ask first". */
  private async asked(request: any): Promise<unknown> {
    if (request?.subtype !== "can_use_tool" || this.closed) throw new Error("Not available in Stolos: " + request?.subtype);
    const { tool_name: tool, input, tool_use_id: id } = request;
    const answer = await this.opts.onPermission({
      toolCall: callUpdate({ id, tool, input }, this.opts.cwd),
      options: [{ optionId: "yes", kind: "allow_once" }, { optionId: "no", kind: "reject_once" }],
    });
    return answer?.outcome?.optionId === "yes" ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: "The user said no." };
  }

  // ---- what it reports ----

  private take(msg: any): void {
    if (this.closed) return;
    if (msg.type === "command_lifecycle") return this.heard(String(msg.command_uuid), String(msg.state));
    if (msg.type === "result") {
      if (this.turn) this.turn.result = msg;
      return;
    }
    if (msg.type === "system" && msg.subtype === "session_state_changed") return msg.state === "idle" ? this.resting() : this.working();
    if (this.summing !== null) {
      // Claude Code says why it did not work as if Claude had said it.
      const why = msg.type === "assistant" ? textOf(msg.message?.content) : msg.compact_result === "failed" ? String(msg.compact_error ?? "") : "";
      if (why) this.summing = why;
      if (msg.type === "assistant") return;
    }
    this.stream.take(msg);
  }

  /** How far one message of ours has come. */
  private heard(id: string, state: string): void {
    const message = this.turn?.messages.get(id);
    if (!message) return;
    if (state === "queued") message.state = "queued";
    else if (state === "started") {
      message.state = "taken";
      message.took?.("absorbed");
    } else {
      message.took?.(state === "completed" ? "absorbed" : "dropped");
      message.state = "done";
    }
  }

  private working(): void {
    clearTimeout(this.turn?.last);
    if (this.turn) this.turn.last = undefined;
  }

  /** Claude rests. What he sent at the last moment is only now taken up, as work of its own, and belongs to this turn. */
  private resting(): void {
    const turn = this.turn;
    if (!turn) return;
    if ([...turn.messages.values()].every((m) => m.state === "done")) return this.finish();
    turn.last ??= setTimeout(() => this.finish(), LAST_MS);
  }

  private finish(): void {
    const turn = this.end();
    if (!turn) return;
    const { result, stopping } = turn;
    // The next look at his plan's allowance should not be an old one.
    this.opts.onSpent();
    if (stopping) return turn.resolve({ stopReason: "cancelled", usage: result?.usage ?? null });
    if (result?.is_error && !this.stream.refused) return turn.reject(new Error(String(result.result || result.errors?.join("; ") || "Claude Code failed")));
    turn.resolve({ stopReason: this.stream.refused ? "refusal" : STOPS[result?.stop_reason] ?? "end_turn", usage: result?.usage ?? null });
    if (!this.measured) void this.measure();
  }

  private fail(why: string): void {
    this.end()?.reject(new Error(why));
  }

  private end(): Turn | null {
    const turn = this.turn;
    clearTimeout(turn?.last);
    this.turn = null;
    return turn;
  }

  /** The size the conversation may reach with this model, for the meter. */
  private async measure(): Promise<void> {
    this.measured = true;
    const use = await this.wire?.ask({ subtype: "get_context_usage" }).catch(() => null);
    this.stream.window = use?.autoCompactThreshold ?? use?.maxTokens ?? this.stream.window;
  }

  // ---- what it is told ----

  prompt(blocks: any[], timeoutMs = 0): Promise<any> {
    const wire = this.wire;
    if (!wire || !this.alive) return Promise.reject(new Error("Claude Code is not running"));
    if (this.turn) return Promise.reject(new Error("Claude is still working"));
    this.stream.newTurn();
    const id = randomUUID();
    const done = new Promise<{ stopReason: string; usage: unknown }>((resolve, reject) => {
      this.turn = { resolve, reject, messages: new Map([[id, { state: "sent" }]]), result: null, stopping: false };
    });
    const content = toContent(blocks);
    wire.say(id, content);
    if (this.opts.unnamed && timeoutMs === 0) void this.name(String(blocks.find((b) => b.type === "text" && !/^\[Stolos/.test(b.text))?.text ?? ""));
    const timer = timeoutMs > 0 ? setTimeout(() => (this.cancel(), this.fail("Claude took too long")), timeoutMs) : undefined;
    return done.finally(() => clearTimeout(timer));
  }

  /** A name for the run from his first message, as fx gives it one. */
  private async name(text: string): Promise<void> {
    this.opts.unnamed = false;
    if (!text.trim()) return;
    const named = await this.wire?.ask({ subtype: "generate_session_title", description: text.slice(0, 2000), persist: false }).catch(() => null);
    if (named?.title && !this.closed) this.opts.onUpdate({ sessionUpdate: "session_info_update", title: String(named.title) });
  }

  steer(text: string): Promise<string> {
    const turn = this.turn;
    if (!this.wire || !turn || turn.stopping) return Promise.reject(new Error("Nothing is running"));
    const id = randomUUID();
    const taken = new Promise<string>((resolve, reject) => turn.messages.set(id, { state: "sent", took: resolve, lost: () => reject(new Error("Claude Code was gone before it took the message")) }));
    // Alone in a message, "/clear" would be a command to Claude Code.
    const beside = text.startsWith("/") ? [{ type: "text", text: "[Stolos, not the user: this came in while you were working.]" }] : [];
    this.wire.say(id, [{ type: "text", text }, ...beside], "next");
    return taken;
  }

  async setOption(configId: string, value: string): Promise<null> {
    if (configId === "model") {
      await this.wire?.ask({ subtype: "set_model", model: value });
      this.measured = false;
    } else if (configId === "effort") await this.wire?.ask({ subtype: "apply_flag_settings", settings: { effortLevel: value } });
    return null;
  }

  async compact(): Promise<any> {
    this.summing = "";
    try {
      const done = await this.prompt([{ type: "text", text: "/compact" }], COMPACT_MS);
      const why = this.summing.replace(/^Error(?: during compaction)?: /, "");
      if (why) throw new Error(/^(?:no|not enough) messages/i.test(why) ? "There is nothing to sum up yet." : "The conversation could not be summed up: " + why);
      return done;
    } finally {
      this.summing = null;
    }
  }

  /** Its own saved conversation has no name anyone sees. */
  rename(): Promise<void> {
    return Promise.resolve();
  }

  cancel(): void {
    const turn = this.turn;
    if (!turn || !this.wire) return;
    turn.stopping = true;
    void this.wire.ask({ subtype: "interrupt", cancel_queued: true }).then((left) => {
      // An older Claude Code would go on with what he sent meanwhile.
      if (left?.still_queued?.length) void this.close();
    }, () => {});
  }

  /** `forget` also deletes the conversation. */
  async close(forget = false): Promise<void> {
    this.closed = true;
    this.end()?.reject(new Error("The run was closed"));
    await this.wire?.close();
    await endRunChildren(this.opts.runId);
    this.unguard();
    if (forget) rmSync(this.opts.folder.own, { recursive: true, force: true });
  }
}
