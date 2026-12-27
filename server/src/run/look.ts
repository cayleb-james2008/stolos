// Intent-aware stall guard: nudges or stops ONLY when a run is genuinely idle with zero active tool or stream progress.
// Never interrupts active research (web_search, web_fetch, tools_search, tools_run, oss_scout) or greenfield builds.
import type { Engine } from "./engine.ts";
import { LOOK_NUDGE, LOOK_STOP } from "./prompt.ts";

/** A request that names a file or a path. */
export const namesFile = (text: string): boolean => {
  for (const token of text.replace(/https?:\/\/\S+/g, " ").split(/\s+/)) {
    if (/[/\\][\w.-]+[/\\]/.test(token)) return true;
    if (/\b(?:Makefile|Dockerfile|README|LICENSE|CHANGELOG)\b/i.test(token)) return true;
    for (let i = token.indexOf("."); i > 0; i = token.indexOf(".", i + 1)) {
      if (/[\w-]/.test(token[i - 1]!) && /^[a-z][a-z0-9]{1,7}(?![\w])/i.test(token.slice(i + 1))) return true;
    }
  }
  return false;
};

/** An edit, ask, helper, note, plan, or active research tool ends or resets the stall guard. */
function settled(u: any): boolean {
  if (u?.sessionUpdate === "plan") return true;
  if (u?.sessionUpdate !== "tool_call" && u?.sessionUpdate !== "tool_call_update") return false;
  if (["edit", "delete", "move"].includes(String(u.kind ?? ""))) return true;
  const name = String(u.name ?? "");
  if (/^(edit|delete|move|write|apply_patch|create|patch)/i.test(name) || name === "subagent") return true;
  const input = (u.rawInput ?? {}) as Record<string, unknown>;
  const ran = [name, input.run, input.tool, input.name, input.toolName].map((x) => String(x ?? "")).join(" ");
  return /ask_him|mcp_stolos_plan|mcp_stolos_note/.test(ran);
}

/** True when the update represents active research or progress (resets stall timers without cutting research). */
function activeProgress(u: any): boolean {
  const kind = String(u?.sessionUpdate ?? "");
  if (kind === "tool_call" || kind === "tool_call_update") {
    const name = String(u?.name ?? "");
    const input = (u?.rawInput ?? {}) as Record<string, unknown>;
    const ran = [name, input.run, input.tool, input.name].map((x) => String(x ?? "")).join(" ");
    if (/web_search|web_fetch|tools_search|tools_run|oss_scout|search|read_file|grep|glob|shell|bash/i.test(ran)) return true;
  }
  return kind === "agent_message_chunk" || kind === "agent_thought_chunk";
}

export class LookWatch {
  private timers = new Set<NodeJS.Timeout>();
  private stopTimer: NodeJS.Timeout | null = null;
  private engine: Engine | null = null;
  private ms: number;
  private emit: (text: string) => void;
  private busy = new Set<string>();

  constructor(ms: number, emit: (text: string) => void = () => {}) {
    this.ms = ms;
    this.emit = emit;
  }

  /** Wrap the engine's prompts: guard against genuine stalls without sabotaging active research or file-named tasks. */
  attach(engine: Engine): void {
    const prompt = engine.prompt.bind(engine);
    engine.prompt = (blocks: unknown[], timeoutMs?: number) => {
      const texts = (Array.isArray(blocks) ? blocks : [])
        .map((b) => (b as { type?: string; text?: unknown }))
        .filter((b) => b?.type === "text")
        .map((b) => String(b.text ?? ""));
      const his = texts.find((t) => !/^(\[Stolos|# Preloaded)/.test(t)) ?? "";
      const quiet = !his.trim() || his.trim().startsWith("/") || namesFile(his);
      return this.run(engine, () => prompt(blocks, timeoutMs), quiet);
    };
  }

  /** One prompt is with the engine. */
  async run(engine: Engine, send: () => Promise<any>, quiet = false): Promise<any> {
    if (quiet) return send();
    this.end();
    this.engine = engine;
    this.armAll();
    try {
      return await send();
    } finally {
      this.end();
    }
  }

  /** What the engine reports while the prompt runs. */
  see(u: any): void {
    if (!this.engine) return;
    if (settled(u)) return this.end();
    this.track(u);
    // Active research or streaming progress resets both nudge and stop clocks.
    if (activeProgress(u)) this.armAll();
    else this.armStop();
  }

  end(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.stopTimer = null;
    this.busy.clear();
    this.engine = null;
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.stopTimer = null;
  }

  private armAll(): void {
    this.clearTimers();
    const at = (ratio: number, fn: () => void) => {
      const t = setTimeout(fn, Math.round(this.ms * ratio));
      t.unref?.();
      this.timers.add(t);
    };
    at(1, () => this.nudge(LOOK_NUDGE));
    at(1.4, () => this.nudge(LOOK_STOP));
    this.armStop();
  }

  private track(u: any): void {
    const id = String(u?.toolCallId ?? "");
    if (!id || (u?.sessionUpdate !== "tool_call" && u?.sessionUpdate !== "tool_call_update")) return;
    const status = String(u?.status ?? "");
    if (!status) return;
    if (status === "completed" || status === "failed") this.busy.delete(id);
    else this.busy.add(id);
  }

  private armStop(): void {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.timers.delete(this.stopTimer);
    }
    const t = setTimeout(() => {
      this.timers.delete(t);
      this.stopTimer = null;
      if (!this.engine) return;
      if (this.busy.size) return this.armStop();
      this.stop();
    }, Math.round(this.ms * 4));
    t.unref?.();
    this.stopTimer = t;
    this.timers.add(t);
  }

  private nudge(text: string): void {
    const engine = this.engine;
    if (!engine?.alive || !engine.steering || this.busy.size) return;
    void engine.steer(text, 0).catch(() => {});
  }

  private stop(): void {
    const engine = this.engine;
    if (!engine?.alive) return;
    this.end();
    this.emit("The run stayed quiet with no progress for a long while, so Stolos stopped it.");
    engine.cancel();
  }
}
