// Stops a run that has changed nothing from searching on: a request that names no file gets a short look,
// then it makes a change, answers, shows a short plan or asks one question.
import type { Engine } from "./engine.ts";
import { LOOK_NUDGE, LOOK_STOP } from "./prompt.ts";

/** A request that names a file or a path is not one of these. */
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

/** An edit, an ask, a helper, a note or a shown plan ends the look. fx runs Stolos's tools through toolbox. */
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

  /** Wrap the engine's prompts: watch each one that is a message of his and not a command. */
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
    const at = (ratio: number, fn: () => void) => {
      const t = setTimeout(fn, Math.round(this.ms * ratio));
      t.unref?.();
      this.timers.add(t);
      return t;
    };
    at(1, () => this.nudge(LOOK_NUDGE));
    at(1.4, () => this.nudge(LOOK_STOP));
    this.armStop();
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
    // Any sign of work keeps the stop away: it only fires on a quiet engine with no tool running.
    this.armStop();
  }

  end(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    this.stopTimer = null;
    this.busy.clear();
    this.engine = null;
  }

  /** A tool call that is still running is writing or checking; it must not be cut. */
  private track(u: any): void {
    const id = String(u?.toolCallId ?? "");
    if (!id || (u?.sessionUpdate !== "tool_call" && u?.sessionUpdate !== "tool_call_update")) return;
    const status = String(u?.status ?? "");
    if (!status) return;
    if (status === "completed" || status === "failed") this.busy.delete(id);
    else this.busy.add(id);
  }

  /** The stop waits until the engine has been quiet for a long while and no tool is running. */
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

  /** Quiet for a long while with nothing changed, planned or asked: end the turn rather than stay on "Working". */
  private stop(): void {
    const engine = this.engine;
    if (!engine?.alive) return;
    this.end();
    this.emit("It found no place for this change and stayed quiet for a long while, so Stolos stopped it. Name the file or the screen to change.");
    engine.cancel();
  }
}
