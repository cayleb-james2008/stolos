import fs from "node:fs";
import path from "node:path";
import { oneLine } from "../util.ts";
import { outputOf } from "./cards.ts";
import type { ToolState } from "../types.ts";

export type Helper = {
  id: string;
  name: string;
  role: string;
  task: string;
  state: "working" | "done" | "failed" | "stopped";
  startedAt: number;
  endedAt?: number;
  doing?: string;
  report?: string;
  steps: number;
  /** The model it runs on, by name, once the engine has said. Never a guess. */
  ran?: string;
};
export type HelperStep = { tool: string; text: string };

const POLL_MS = 500;
const PARENT_BYTES = 4 * 1024 * 1024;
const CHILD_BYTES = 128 * 1024;

/** The last `max` bytes of a log, as parsed lines. Read only. */
function tailLines(file: string, max: number): any[] {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.min(size, max));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length);
    const lines = buf.toString("utf8").split("\n");
    if (buf.length < size) lines.shift();
    return lines.flatMap((line) => {
      try {
        return line ? [JSON.parse(line)] : [];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function argsOf(json: unknown): Record<string, unknown> {
  try {
    return JSON.parse(String(json));
  } catch {
    return {}; // the name alone still says something
  }
}

/** The model the newest of these lines says was asked; a helper's log names it from its first step. */
function modelIn(lines: any[]): string | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    const model = line?.kind === "item" && line.type === "model_call" ? line.data?.model : line?.kind === "set" && line.key === "prefs" ? line.value?.model : undefined;
    if (typeof model === "string" && model) return model;
  }
  return undefined;
}

/** What a helper does right now, in words. */
export function stepText(tool: string, args: Record<string, unknown>): string {
  const file = String(args.path ?? args.file_path ?? args.pattern ?? "");
  if (tool === "shell") return "Running " + oneLine(String(args.command ?? "a command"), 80);
  if (tool === "read_file") return "Reading " + file;
  if (tool === "write_file" || tool === "edit_file") return "Editing " + file;
  if (tool === "grep_files" || tool === "glob_files") return "Searching " + file;
  return "Using " + tool;
}

function stepsFrom(lines: any[]): HelperStep[] {
  const out: HelperStep[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    if (line?.kind !== "item" || (line.type !== "tool_call" && line.type !== "tool_running")) continue;
    const d = line.data || {};
    if (seen.has(d.call_id)) continue;
    seen.add(d.call_id);
    out.push({ tool: String(d.tool_name), text: stepText(String(d.tool_name), argsOf(d.arguments_json)) });
  }
  return out.slice(-200);
}

export type HelperOptions = {
  emit: (helper: Helper) => void;
  /** fx's own folder, where it keeps session logs. */
  fxHome: string;
  sessionId: () => string;
  watching: () => boolean;
  /** A model's name as the picker shows it. */
  nameOf?: (id: string) => string;
};

/** The helpers of a run, seen through the main agent's tool calls. What they do right now comes from fx's logs, or from
 *  the engine itself when it says so. */
export class Helpers {
  private list = new Map<string, Helper>();
  private children = new Map<string, string>();
  private told = new Map<string, HelperStep[]>();
  private models = new Map<string, string>();
  private timer: NodeJS.Timeout | null = null;
  private opts: HelperOptions;

  constructor(opts: HelperOptions) {
    this.opts = opts;
  }

  see(tool: ToolState): void {
    if (tool.name !== "subagent") return;
    const input = (tool.rawInput || {}) as Record<string, unknown>;
    const name = typeof input.agent === "string" ? input.agent.slice(0, 60) : "";
    if (!name) return;
    const helper = this.list.get(name);
    if (input.action === "stop" || input.action === "close") {
      if (helper?.state === "working") this.end(helper, "stopped");
      return;
    }
    if (input.action !== "message") return;
    const text = outputOf(tool);
    const report = /^Subagent report[^\n]*\n([\s\S]*)$/.exec(text.trim());
    if (tool.status === "pending" && helper?.state !== "working") {
      const role = typeof input.profile === "string" && input.profile ? input.profile : "helper";
      const task = String(input.message ?? "").slice(0, 600);
      this.put({
        id: "helper_" + name,
        name,
        role: helper?.role ?? role,
        task,
        state: "working",
        startedAt: Date.now(),
        steps: 0,
        ran: this.models.get(name),
      });
      this.poll();
    } else if (report && helper) {
      let parsed: { outcome?: string; output?: string; child_id?: string } = {};
      try {
        parsed = JSON.parse(report[1]);
      } catch {
        parsed = { outcome: "completed", output: report[1] };
      }
      if (parsed.child_id) this.children.set(name, parsed.child_id);
      const outcome = String(parsed.outcome);
      const state = /^(completed|ok)$/.test(outcome) ? "done" : /cancel|interrupt|stop/.test(outcome) ? "stopped" : "failed";
      if (helper.state === "working" || helper.report !== parsed.output) {
        helper.report = String(parsed.output ?? "").slice(0, 8000);
        helper.steps = Math.max(helper.steps, this.steps(name).length);
        this.end(helper, state);
      }
    } else if (helper?.state === "working" && (tool.status === "failed" || /^\{"ok":false/.test(text.trim()))) {
      helper.report = oneLine(text, 600);
      this.end(helper, "failed");
    }
  }

  /** The engine says which model a helper runs on. */
  ranOn(name: string, id: string): void {
    const ran = this.opts.nameOf?.(id) ?? id;
    if (this.models.get(name) === ran) return;
    this.models.set(name, ran);
    const helper = this.list.get(name);
    if (!helper) return;
    helper.ran = ran;
    this.put(helper);
  }

  /** A step the engine reported. */
  tell(name: string, step: HelperStep): void {
    this.told.set(name, [...(this.told.get(name) ?? []), step].slice(-200));
    const helper = this.list.get(name);
    if (helper?.state !== "working") return;
    helper.doing = step.text;
    helper.steps++;
    this.put(helper);
  }

  private put(helper: Helper): void {
    this.list.set(helper.name, helper);
    this.opts.emit({ ...helper });
  }

  private end(helper: Helper, state: Helper["state"]): void {
    // A short job may be over before anyone looked at its log.
    const child = this.models.has(helper.name) ? null : this.childOf(helper.name);
    const id = child && modelIn(tailLines(this.logOf(child), CHILD_BYTES));
    if (id) {
      helper.ran = this.opts.nameOf?.(id) ?? id;
      this.models.set(helper.name, helper.ran);
    }
    helper.state = state;
    helper.endedAt = Date.now();
    delete helper.doing;
    this.put(helper);
  }

  stopAll(): void {
    for (const helper of this.list.values()) if (helper.state === "working") this.end(helper, "stopped");
    this.stopPolling();
  }

  private stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private logOf(session: string): string {
    return path.join(this.opts.fxHome, "sessions", "v2", session, "log.jsonl");
  }

  private childOf(name: string): string | null {
    const known = this.children.get(name);
    if (known) return known;
    const parent = this.opts.sessionId();
    if (!/^[\w-]+$/.test(parent)) return null;
    for (const line of tailLines(this.logOf(parent), PARENT_BYTES)) {
      if (line?.kind === "child_spawned" && typeof line.child === "string" && /^[\w-]+$/.test(line.child) && line.data?.agent) {
        this.children.set(String(line.data.agent), line.child);
      }
    }
    return this.children.get(name) ?? null;
  }

  /** That helper's own steps, oldest first. */
  steps(name: string): HelperStep[] {
    const told = this.told.get(name);
    if (told) return told;
    const child = this.childOf(name);
    return child && /^[\w-]+$/.test(child) ? stepsFrom(tailLines(this.logOf(child), 2 * 1024 * 1024)) : [];
  }

  private poll(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.look(), POLL_MS);
    this.timer.unref();
  }

  private look(): void {
    const working = [...this.list.values()].filter((h) => h.state === "working");
    if (!working.length) return this.stopPolling();
    if (!this.opts.watching()) return;
    for (const helper of working) {
      const child = this.childOf(helper.name);
      if (!child) continue;
      const lines = tailLines(this.logOf(child), CHILD_BYTES);
      const steps = stepsFrom(lines);
      // fx often writes a helper's tool calls only when its work ends; until then the usage
      // records are the one sign of progress.
      const calls = lines.filter((l) => l?.kind === "set" && l.key === "usage").length;
      const model = modelIn(lines);
      if (model) this.ranOn(helper.name, model);
      const count = Math.max(steps.length, calls);
      const doing = steps.at(-1)?.text;
      if (doing !== helper.doing || count !== helper.steps) {
        if (doing) helper.doing = doing;
        helper.steps = count;
        this.put(helper);
      }
    }
  }
}

