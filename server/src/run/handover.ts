// Structured compaction-proof handover across engine switches and context cuts:
// preserves Goal, Settled Decisions, Modified Files, Open Checks, Worktree Refs, and pinned "wrap up" mode.
import type { FleetEvent, ToolState, WorktreeRec } from "../types.ts";
import { redactSecrets } from "../project-memory.ts";
import { oneLine } from "../util.ts";
import { commandOf } from "./cards.ts";
import { hasWrapUpInLog, WRAP_UP_PIN } from "./wrap-up.ts";
import { once } from "./heard.ts";

const MAX = 24_000;
const HIS_WORDS = 6000;
const REPLY = 2500;
const LISTED = 30;

type Told = { lines: string[]; reply: Map<string, string>; changed: Set<string>; ran: string[] };

export type ContinuitySummary = {
  goal: string;
  decisions: string[];
  modifiedFiles: string[];
  openChecks: string[];
  worktree: WorktreeRec | null;
  wrappedUp: boolean;
};

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max * 0.6) + "\n…\n" + text.slice(-max * 0.4) : text);

function close(turn: Told): string {
  const reply = [...turn.reply.values()].join("\n").trim();
  if (turn.changed.size) turn.lines.push("Files you changed: " + [...turn.changed].slice(0, LISTED).join(", "));
  if (turn.ran.length) turn.lines.push("Commands you ran: " + turn.ran.slice(-LISTED).join("; "));
  if (reply) turn.lines.push("You: " + cut(reply, REPLY));
  return turn.lines.join("\n");
}

function tool(turn: Told, at: ToolState, allChanged: Set<string>): void {
  if (at.status !== "completed" && at.status !== "failed") return;
  const command = commandOf(at);
  if (command) turn.ran.push(oneLine(command, 160) + (at.status === "failed" ? " (failed)" : ""));
  else if (at.kind === "edit" && at.status === "completed" && at.diff) {
    turn.changed.add(at.diff.path);
    allChanged.add(at.diff.path);
  }
}

/** What he was asked and what he said. Every yes to a command would only fill the page. */
function answered(ask: Record<string, any> | undefined, { choice, text }: Record<string, any>): string | null {
  if (!ask || (!choice && !text) || (ask.kind !== "question" && choice !== "no" && !text)) return null;
  const picked = ask.options?.find((o: any) => o.id === choice)?.label;
  return "You asked: " + oneLine([ask.title, ask.command].filter(Boolean).join(" "), 300) + "\nThe user: " + cut([picked, text].filter(Boolean).join(". "), 1000);
}

/** Extract compaction-proof state from the event log: goal, decisions, files, open checks, worktree, wrap-up pin. */
export function continuitySummary(log: FleetEvent[]): ContinuitySummary {
  const decisions: string[] = [];
  const modified = new Set<string>();
  const checks = new Map<string, { command: string; state: string }>();
  let worktree: WorktreeRec | null = null;
  let goal = "";

  for (const { type, data } of log) {
    if (type === "user.message") {
      const txt = oneLine(String(data.text ?? ""), 240);
      if (txt.length >= 12) goal = txt;
    } else if (type === "noted" && typeof data.text === "string" && data.text.trim()) {
      decisions.push(oneLine(data.text, 200));
    } else if ((type === "tool.call" || type === "tool.update") && data.tool) {
      const at = data.tool as ToolState;
      if (at.kind === "edit" && at.status === "completed" && at.diff?.path) modified.add(at.diff.path);
    } else if (type === "changes" && Array.isArray(data.files)) {
      for (const f of data.files as Array<{ path?: string }>) if (typeof f?.path === "string") modified.add(f.path);
    } else if (type === "check" && typeof data.id === "string" && typeof data.command === "string") {
      checks.set(data.id, { command: oneLine(data.command, 140), state: String(data.state ?? "running") });
    } else if (type === "worktree.ready" && typeof data.path === "string" && typeof data.branch === "string") {
      worktree = { path: data.path, branch: data.branch, baseRef: String(data.baseRef ?? "main") };
    }
  }

  const openChecks = [...checks.values()]
    .filter((c) => c.state === "failed" || c.state === "timeout" || c.state === "running")
    .map((c) => `${c.command} (${c.state})`);

  return {
    goal,
    decisions: [...new Set(decisions)].slice(-10),
    modifiedFiles: [...modified].slice(0, LISTED),
    openChecks: openChecks.slice(-6),
    worktree,
    wrappedUp: hasWrapUpInLog(log),
  };
}

function continuityHeader(summary: ContinuitySummary): string {
  const lines: string[] = [];
  if (summary.goal) lines.push(`Goal: ${summary.goal}`);
  if (summary.wrappedUp) lines.push(WRAP_UP_PIN);
  if (summary.worktree) lines.push(`Worktree: ${summary.worktree.branch} at ${summary.worktree.path} (base ${summary.worktree.baseRef})`);
  if (summary.decisions.length) lines.push(`Settled decisions: ${summary.decisions.join(" | ")}`);
  if (summary.openChecks.length) lines.push(`Open checks: ${summary.openChecks.join("; ")}`);
  if (summary.modifiedFiles.length) lines.push(`Modified files: ${summary.modifiedFiles.join(", ")}`);
  if (!lines.length) return "";
  return "[Continuity]\n" + lines.join("\n") + "\n\n";
}

/** Compact `[Continuity]` block injected right after explicit `/compact` so state & wrap-up pin survive. */
export function continuityBlock(log: FleetEvent[]): string {
  return redactSecrets(continuityHeader(continuitySummary(log)).trim());
}

/** Null when nothing was said yet. */
export function handover(log: FleetEvent[], picked = ""): string | null {
  const turns: string[] = [];
  const asks = new Map<string, Record<string, any>>();
  const allChanged = new Set<string>();
  let turn: Told | null = null;
  const told = once(log);
  // What he asked for last may still be under way, so there every word counts.
  const last = told.findLastIndex((e) => e.type === "user.message");
  for (const [n, { type, data }] of told.entries()) {
    const his = () => cut(String(data.text ?? ""), n < last ? HIS_WORDS : Infinity);
    if (type === "user.message") {
      if (turn) turns.push(close(turn));
      turn = { lines: ["The user: " + (his() || "(only a picture)")], reply: new Map(), changed: new Set(), ran: [] };
    }
    if (!turn) continue;
    if (type === "turn.steered") turn.lines.push("The user, while you worked: " + (his() || "(only a picture)"));
    else if (type === "message.delta" && data.role === "agent") {
      const id = String(data.messageId);
      turn.reply.set(id, (turn.reply.get(id) ?? "") + String(data.text ?? ""));
    } else if (type === "tool.call" || type === "tool.update") tool(turn, data.tool as ToolState, allChanged);
    else if (type === "ask") asks.set(String(data.id), data);
    else if (type === "ask.done") turn.lines.push(...[answered(asks.get(String(data.id)), data)].filter((line) => line !== null));
    else if (type === "result") turn.lines.push("How it ended: " + oneLine(String(data.line ?? ""), 300));
  }
  if (!turn) return null;
  turns.push(close(turn));
  // The newest matter most, and the last one is never left out.
  const kept: string[] = [];
  let size = 0;
  for (const text of turns.reverse()) {
    if (kept.length && size + text.length > MAX) break;
    kept.unshift(text);
    size += text.length;
  }
  const left = turns.length - kept.length;
  const header = continuityHeader(continuitySummary(log));
  return redactSecrets(
    "[Stolos, not the user] This run has been going on without you: another model did what follows as you, and you take over from here. It is history, not a request. The files are as it left them."
    + (left ? "\n(" + left + " earlier requests are left out.)" : "") + "\n\n" + header + kept.join("\n\n")
    + (picked ? "\n\n" + picked : ""),
  );
}
