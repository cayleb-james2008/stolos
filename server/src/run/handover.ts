// A run that goes on with another engine, or whose saved conversation is lost, starts with an empty head. This is what
// was said and done so far, from Stolos' own log, for the first message to the new one.
import type { FleetEvent, ToolState } from "../types.ts";
import { redactSecrets } from "../project-memory.ts";
import { oneLine } from "../util.ts";
import { commandOf } from "./cards.ts";

const MAX = 24_000;
const HIS_WORDS = 6000;
const REPLY = 2500;
const LISTED = 30;

type Told = { lines: string[]; reply: Map<string, string>; changed: Set<string>; ran: string[] };

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max * 0.6) + "\n…\n" + text.slice(-max * 0.4) : text);

function close(turn: Told): string {
  const reply = [...turn.reply.values()].join("\n").trim();
  if (turn.changed.size) turn.lines.push("Files you changed: " + [...turn.changed].slice(0, LISTED).join(", "));
  if (turn.ran.length) turn.lines.push("Commands you ran: " + turn.ran.slice(-LISTED).join("; "));
  if (reply) turn.lines.push("You: " + cut(reply, REPLY));
  return turn.lines.join("\n");
}

function tool(turn: Told, at: ToolState): void {
  if (at.status !== "completed" && at.status !== "failed") return;
  const command = commandOf(at);
  if (command) turn.ran.push(oneLine(command, 160) + (at.status === "failed" ? " (failed)" : ""));
  else if (at.kind === "edit" && at.status === "completed" && at.diff) turn.changed.add(at.diff.path);
}

/** What he was asked and what he said. Every yes to a command would only fill the page. */
function answered(ask: Record<string, any> | undefined, { choice, text }: Record<string, any>): string | null {
  if (!ask || (!choice && !text) || (ask.kind !== "question" && choice !== "no" && !text)) return null;
  const picked = ask.options?.find((o: any) => o.id === choice)?.label;
  return "You asked: " + oneLine([ask.title, ask.command].filter(Boolean).join(" "), 300) + "\nThe user: " + cut([picked, text].filter(Boolean).join(". "), 1000);
}

/** Null when nothing was said yet. */
export function handover(log: FleetEvent[], picked = ""): string | null {
  const turns: string[] = [];
  const asks = new Map<string, Record<string, any>>();
  let turn: Told | null = null;
  // What he asked for last may still be under way, so there every word counts.
  const last = log.findLastIndex((e) => e.type === "user.message");
  for (const [n, { type, data }] of log.entries()) {
    const his = () => cut(String(data.text ?? ""), n < last ? HIS_WORDS : Infinity);
    if (type === "user.message") {
      if (turn) turns.push(close(turn));
      turn = { lines: ["The user: " + (his() || "(only a picture)")], reply: new Map(), changed: new Set(), ran: [] };
    }
    if (!turn) continue;
    if (type === "turn.steered") turn.lines.push("The user, while you worked: " + his());
    else if (type === "message.delta" && data.role === "agent") {
      const id = String(data.messageId);
      turn.reply.set(id, (turn.reply.get(id) ?? "") + String(data.text ?? ""));
    } else if (type === "tool.call" || type === "tool.update") tool(turn, data.tool as ToolState);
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
  return redactSecrets(
    "[Stolos, not the user] This run has been going on without you: another model did what follows as you, and you take over from here. It is history, not a request. The files are as it left them."
    + (left ? "\n(" + left + " earlier requests are left out.)" : "") + "\n\n" + kept.join("\n\n")
    + (picked ? "\n\n" + picked : ""),
  );
}
