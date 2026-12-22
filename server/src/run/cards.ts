import type { ToolState } from "../types.ts";
import { toolDiff } from "./diff.ts";

const MAX_TEXT = 64 * 1024;
const KINDS = new Set(["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "switch_mode", "other"]);
const WAITS = new Set(["interact", "stop", "wait", "output", "poll", "status", "kill"]);

/** Bound agent text that is kept, logged and sent: arguments keep their start, output its end. */
function cap(value: unknown, keepEnd: boolean, depth = 0): unknown {
  if (typeof value === "string") {
    if (value.length <= MAX_TEXT) return value;
    const note = "…[" + (value.length - MAX_TEXT) + " characters left out]…";
    return keepEnd ? note + value.slice(-MAX_TEXT) : value.slice(0, MAX_TEXT) + note;
  }
  if (depth >= 6 || !value || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.slice(0, 500).map((v) => cap(v, keepEnd, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, cap(v, keepEnd, depth + 1)]));
}

export function commandOf(tool: ToolState): string {
  const input = tool.rawInput as { command?: unknown; cmd?: unknown } | null | undefined;
  const c = input?.command ?? input?.cmd;
  return Array.isArray(c) ? c.join(" ") : typeof c === "string" ? c : "";
}

export function isShell(tool: ToolState): boolean {
  return tool.kind === "execute" || /^(shell|bash|exec|execute|run_command|terminal)$/i.test(tool.name || "");
}

export function outputOf(tool: ToolState): string {
  const parts: string[] = [];
  const raw = tool.rawOutput;
  if (typeof raw === "string") parts.push(raw);
  else if (raw && typeof raw === "object") {
    for (const k of ["stdout", "stderr", "output", "text"]) {
      const v = (raw as Record<string, unknown>)[k];
      if (typeof v === "string") parts.push(v);
    }
  }
  for (const item of tool.content || []) {
    const c = item as { text?: unknown; content?: { text?: unknown } } | null;
    const text = c?.content?.text ?? c?.text;
    if (typeof text === "string") parts.push(text);
  }
  return parts.join("\n");
}

/** The exit code of a finished command. fx often sends only completed or failed. */
export function exitOf(tool: ToolState): number | null {
  const raw = tool.rawOutput as Record<string, unknown> | null | undefined;
  if (raw && typeof raw === "object") {
    if (raw.timed_out === true || raw.timedOut === true) return null;
    for (const k of ["exit_code", "exitCode", "exit_status", "returncode"]) {
      if (typeof raw[k] === "number") return raw[k] as number;
    }
  }
  const last = outputOf(tool).trimEnd().split("\n").pop()?.trim() || "";
  const said = /^(?:exit_code=|(?:(?:the )?(?:command|process) )?exit(?:ed)?(?: with)?(?: code| status)?:? ?)(-?\d+)$/i.exec(last);
  if (said) return Number(said[1]);
  return tool.status === "completed" ? 0 : 1;
}

export type CardChange = { tool: ToolState; first: boolean; started: boolean; finished: boolean; output: string };

/** The tool cards of one run, merged from fx's updates. */
export class Cards {
  private tools = new Map<string, ToolState>();
  private alias = new Map<string, string>();
  private lastShell = "";
  /** A command's output as it streamed: fx ends the card with only a cut preview. */
  private streamed = new Map<string, string>();
  private project: string;

  constructor(project: string) {
    this.project = project;
  }

  get(id: string): ToolState | undefined {
    return this.tools.get(this.alias.get(id) ?? id);
  }

  merge(u: any): CardChange | null {
    const rawId = String(u.toolCallId || "");
    if (!rawId) return null;
    // A later "interact" or "stop" call is a wait on a command that already has a card.
    const action = (u.rawInput as { action?: unknown } | undefined)?.action;
    if (!this.tools.has(rawId) && typeof action === "string" && WAITS.has(action) && /^(shell|bash)$/i.test(String(u.name || "")) && this.lastShell) {
      this.alias.set(rawId, this.lastShell);
    }
    const id = this.alias.get(rawId) ?? rawId;
    const folded = id !== rawId;
    const prev = this.tools.get(id);
    const next: ToolState = prev ? { ...prev } : { toolCallId: id, status: "pending" };
    if (folded) {
      // The wait has no name, command or status of its own; only new output counts.
      if (u.content !== undefined) next.content = cap(u.content, true) as unknown[];
      if (u.rawOutput !== undefined) next.rawOutput = cap(u.rawOutput, true);
      if ((action === "stop" || action === "kill") && u.status === "completed") next.status = "failed";
    } else {
      for (const k of ["name", "title", "kind", "status", "locations"] as const) {
        if (u[k] !== undefined && u[k] !== "") (next as any)[k] = u[k];
      }
      if (next.kind !== undefined) next.kind = KINDS.has(next.kind) ? next.kind : "other";
      if (next.name !== undefined) next.name = String(next.name).replace(/[^A-Za-z0-9_.:/-]/g, "").slice(0, 120);
      if (u.rawInput !== undefined) next.rawInput = cap(u.rawInput, false);
      if (u.rawOutput !== undefined) next.rawOutput = cap(u.rawOutput, true);
      if (u.content !== undefined) next.content = cap(u.content, true) as unknown[];
      const done = next.status === "completed" || next.status === "failed";
      // What was really changed wins over what was planned.
      if (u.diff) next.diff = u.diff;
      else if (next.kind === "edit" && !next.diff) next.diff = toolDiff(this.project, next.rawInput, u.content, done);
    }
    this.tools.set(id, next);
    if (isShell(next) && !folded) this.lastShell = id;
    if (isShell(next) && u.status !== "completed" && u.status !== "failed" && u.content !== undefined) {
      this.streamed.set(id, ((this.streamed.get(id) ?? "") + outputOf({ ...next, rawOutput: undefined, content: u.content })).slice(-MAX_TEXT));
    }
    // Claude hands over the whole output at once; the card keeps only its end.
    if (typeof u.output === "string") this.streamed.set(id, u.output.slice(-MAX_TEXT));
    const over = (s?: string) => s === "completed" || s === "failed";
    return { tool: next, first: !prev, started: !prev, finished: over(next.status) && !over(prev?.status), output: this.streamed.get(id) || outputOf(next) };
  }

  /** Close every card that never finished and return them. */
  failOpen(text: string): ToolState[] {
    const out: ToolState[] = [];
    for (const [id, tool] of this.tools) {
      if (tool.status === "completed" || tool.status === "failed") continue;
      const failed: ToolState = { ...tool, status: "failed", content: [{ type: "content", content: { type: "text", text } }] };
      this.tools.set(id, failed);
      out.push(failed);
    }
    return out;
  }
}
