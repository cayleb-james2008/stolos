// What Claude Code reports while it works, told on as the session updates Stolos knows from fx.
import { resetText } from "../model-proxy.ts";
import { stepText } from "../run/helpers.ts";
import { oneLine } from "../util.ts";
import { WINDOW } from "./folder.ts";
import { callUpdate, isHelper, resultUpdate, textOf, type Call } from "./tools.ts";

export type StreamOptions = {
  project: string;
  emit: (update: Record<string, unknown>) => void;
  /** The end of an output that was too long to be sent along, from the file Claude Code kept it in. */
  kept: (file: string) => string | undefined;
  /** What a helper was called, by its number, from the files Claude Code keeps: this program may have started since. */
  called: (id: string) => string | undefined;
};

const WINDOWS: Record<string, string> = { five_hour: "5-hour", seven_day: "weekly", seven_day_opus: "weekly Opus", seven_day_sonnet: "weekly Sonnet" };
const SIGNED_OUT = "Claude Code is signed out. Run `claude` in a terminal, sign in there, and send your message again.";
const SIGN_IN = new Set(["authentication_failed", "oauth_org_not_allowed", "account_on_hold", "verification_required"]);
const TELL_AFTER = 3;

type Usage = { input_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number; output_tokens?: number };
const sum = (u: Usage | undefined) => (u?.input_tokens ?? 0) + (u?.cache_creation_input_tokens ?? 0) + (u?.cache_read_input_tokens ?? 0);

export class ClaudeStream {
  private opts: StreamOptions;
  /** How long the conversation may get before Claude sums it up. */
  window = WINDOW;
  /** The model service said no in this turn, and the run has been told why. */
  refused = false;
  private message = "";
  private read = 0;
  /** Replies that came piece by piece; the same text follows once more in one part. */
  private live = new Set<string>();
  /** Changes whose text is still being written, by their place in the reply. */
  private writing = new Map<number, { id: string; tool: string; json: string }>();
  private calls = new Map<string, Call>();
  private helpers = new Set<string>();
  /** Claude Code's numbers for its helpers, and their names here. */
  private numbers = new Map<string, string>();
  private limit: any = null;
  private told = new Set<string>();

  constructor(opts: StreamOptions) {
    this.opts = opts;
  }

  newTurn(): void {
    this.refused = false;
    this.told.delete("busy");
    this.live.clear();
  }

  take(msg: any): void {
    if (msg.type === "stream_event") return this.piece(msg);
    if (msg.type === "assistant") return this.said(msg);
    if (msg.type === "user") return this.results(msg);
    if (msg.type === "rate_limit_event") return this.limits(msg.rate_limit_info);
    if (msg.type === "system") return this.system(msg);
  }

  /** Once per turn, or once per run for what does not change. */
  private once(key: string, text: string, tone = "warn"): void {
    if (this.told.has(key)) return;
    this.told.add(key);
    this.opts.emit({ sessionUpdate: "notice", text, tone });
  }

  private piece(msg: any): void {
    // The chat gets a helper's report, not its words on the way there.
    if (msg.parent_tool_use_id) return;
    const { emit } = this.opts;
    const e = msg.event ?? {};
    if (e.type === "message_start") {
      this.message = String(e.message?.id);
      this.live.add(this.message);
      this.writing.clear();
      this.read = sum(e.message?.usage);
    } else if (e.type === "content_block_start" && e.content_block?.type === "tool_use" && /^(Write|Edit)$/.test(e.content_block.name)) {
      this.writing.set(e.index, { id: e.content_block.id, tool: e.content_block.name, json: "" });
    } else if (e.type === "content_block_delta") {
      const messageId = this.message + "#" + e.index;
      const { type, text, thinking, partial_json } = e.delta ?? {};
      if (type === "text_delta" && text) emit({ sessionUpdate: "agent_message_chunk", messageId, content: { type: "text", text } });
      else if (type === "thinking_delta" && thinking) emit({ sessionUpdate: "agent_thought_chunk", messageId, content: { type: "text", text: thinking } });
      else if (type === "input_json_delta") this.named(e.index, String(partial_json ?? ""));
    } else if (e.type === "message_delta") {
      this.used((sum(e.usage) || this.read) + (e.usage?.output_tokens ?? 0));
    }
  }

  private used(tokens: number): void {
    if (tokens) this.opts.emit({ sessionUpdate: "usage_update", used: tokens, size: this.window });
  }

  /** A long file takes a while to write. Its card opens as soon as its name is known. */
  private named(index: number, json: string): void {
    const at = this.writing.get(index);
    if (!at) return;
    at.json += json;
    const name = /"file_path"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(at.json)?.[1];
    if (!name) return;
    this.writing.delete(index);
    this.opts.emit(callUpdate({ id: at.id, tool: at.tool, input: { file_path: JSON.parse(name) } }, this.opts.project));
  }

  private said(msg: any): void {
    const { id, content } = msg.message ?? {};
    // One that goes on with new words still carries the call it began with.
    const inside = msg.parent_tool_use_id ? this.calls.get(msg.parent_tool_use_id)?.helper ?? this.numbers.get(msg.agent_id) : undefined;
    if (msg.error && !msg.parent_tool_use_id) return this.no(String(msg.error), textOf(content));
    const ran = String(msg.message?.model ?? "");
    if (inside && ran && !ran.startsWith("<")) this.opts.emit({ sessionUpdate: "helper_model", agent: inside, model: ran });
    for (const part of Array.isArray(content) ? content : []) {
      if (part.type === "tool_use") {
        if (!msg.parent_tool_use_id) this.call(part);
        else if (inside) this.step(inside, part);
      } else if (part.type === "text" && !msg.parent_tool_use_id && !this.live.has(String(id))) {
        this.opts.emit({ sessionUpdate: "agent_message_chunk", messageId: String(id), content: { type: "text", text: String(part.text) } });
      }
    }
  }

  private call(part: any): void {
    const call: Call = { id: String(part.id), tool: String(part.name), input: part.input ?? {} };
    if (call.tool === "SendMessage") call.helper = this.known(String(call.input.to));
    else if (isHelper(call.tool)) call.helper = this.nameHelper(String(call.input.description || call.input.subagent_type || "Helper"));
    this.calls.set(call.id, call);
    this.opts.emit(callUpdate(call, this.opts.project));
  }

  /** Two helpers of one name would share one row on the screen. */
  private nameHelper(wanted: string): string {
    const base = oneLine(wanted, 50);
    let name = base;
    for (let n = 2; this.helpers.has(name); n++) name = base + " " + n;
    this.helpers.add(name);
    return name;
  }

  /** The helper new words go to: it keeps its row. */
  private known(to: string): string {
    const name = this.numbers.get(to) ?? oneLine(this.opts.called(to) ?? to, 50);
    this.helpers.add(name);
    return name;
  }

  private step(helper: string, part: any): void {
    const { rawInput, name } = callUpdate({ id: "", tool: String(part.name), input: part.input ?? {} }, this.opts.project);
    this.opts.emit({ sessionUpdate: "helper_step", agent: helper, tool: name, text: stepText(String(name), rawInput as Record<string, unknown>) });
  }

  private results(msg: any): void {
    // What Claude Code says to itself, and what happened inside a helper.
    if (msg.isReplay || msg.isSynthetic || msg.parent_tool_use_id) return;
    const content = msg.message?.content;
    for (const part of Array.isArray(content) ? content : []) {
      const call = part.type === "tool_result" ? this.calls.get(part.tool_use_id) : undefined;
      if (!call) continue;
      this.calls.delete(call.id);
      const made = msg.tool_use_result;
      const file = made?.persistedOutputPath;
      this.opts.emit(resultUpdate(call, part, made, this.opts.project, typeof file === "string" ? this.opts.kept(file) : undefined));
    }
  }

  private system(msg: any): void {
    if (msg.subtype === "compact_boundary") {
      const { trigger, post_tokens } = msg.compact_metadata ?? {};
      if (trigger === "auto") this.opts.emit({ sessionUpdate: "notice", text: "The conversation had grown long, so Claude summed it up and goes on from there.", tone: "info", summed: true });
      this.used(post_tokens ?? 0);
    } else if (/^model_refusal/.test(msg.subtype) && msg.content) {
      this.opts.emit({ sessionUpdate: "notice", text: String(msg.content), tone: "warn" });
    } else if (msg.subtype === "task_started") {
      const helper = this.calls.get(msg.tool_use_id)?.helper;
      if (helper) this.numbers.set(String(msg.task_id), helper);
    } else if (msg.subtype === "api_retry" && msg.attempt >= TELL_AFTER && !SIGN_IN.has(String(msg.error))) {
      this.once("busy", "Claude is busy. Trying again.");
    }
  }

  private limits(info: any): void {
    this.limit = info ?? null;
    if (info?.isUsingOverage) this.once("extra", "Your Claude plan is used up. This now runs on the extra usage you switched on, which costs money. Stop it if you do not want that.");
  }

  /** The model service refused. The run gets one sentence, and whether another model could go on. */
  private no(kind: string, text: string): void {
    this.refused = true;
    const full = this.limit?.status === "rejected";
    const line = SIGN_IN.has(kind) ? SIGNED_OUT
      : kind === "rate_limit" && full ? "Claude: the " + (WINDOWS[this.limit.rateLimitType] ?? "usage") + " limit is used up." + resetText(this.limit.resetsAt ? this.limit.resetsAt * 1000 : null)
      : kind === "rate_limit" || kind === "overloaded" ? "Claude is too busy right now. Try again in a few minutes."
      : oneLine(text, 300) || "Claude did not answer.";
    this.opts.emit({ sessionUpdate: "refused", text: line, limit: ["rate_limit", "overloaded", "billing_error"].includes(kind) });
  }
}
