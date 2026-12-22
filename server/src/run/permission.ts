import { oneLine } from "../util.ts";
import type { ToolState } from "../types.ts";
import type { AskOption, Asks } from "./asks.ts";
import { commandOf, type Cards } from "./cards.ts";
import { toolDiff } from "./diff.ts";
import { HIDDEN } from "./door.ts";

/** What fx wants to run, with every character he could not see written out. */
const visible = (text: string) => text.replace(HIDDEN, (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));

export type TurnGrant = { all: boolean };

const select = (optionId: string) => ({ outcome: { outcome: "selected", optionId } });
const CANCELLED = { outcome: { outcome: "cancelled" } };
export const YES_NO: AskOption[] = [
  { id: "yes", label: "Yes", tone: "primary" },
  { id: "all", label: "Yes to all this turn", tone: "plain" },
  { id: "no", label: "No", tone: "plain" },
];

/** "Ask first" for a check the agent asks Stolos to run. Null when it may run, else what the agent is told. */
export async function askCheck(command: string, asks: Asks, grant: TurnGrant): Promise<string | null> {
  if (grant.all) return null;
  const answer = await asks.ask({ kind: "command", from: "main", title: "Run this check?", command, options: YES_NO, freeText: true });
  if (answer.choice === "all") grant.all = true;
  if (answer.choice === "yes" || answer.choice === "all") return null;
  return answer.text ? "The user did not say yes, so it did not run. The answer was: " + answer.text : "The user said no, so it did not run.";
}

/** "Ask first": fx's request becomes one card with the diff or the command. */
export async function askPermission(params: any, asks: Asks, cards: Cards, project: string, grant: TurnGrant, say: (words: string) => void): Promise<unknown> {
  const options: { optionId?: unknown; kind?: unknown }[] = Array.isArray(params?.options) ? params.options : [];
  const pick = (prefix: string) => {
    const found = options.find((o) => o.kind === prefix + "_once") ?? options.find((o) => String(o.kind).startsWith(prefix));
    return typeof found?.optionId === "string" ? found.optionId : null;
  };
  const allow = pick("allow");
  const reject = pick("reject");
  if (!allow) return CANCELLED;
  if (grant.all) return select(allow);
  const incoming = (params.toolCall || {}) as ToolState;
  const tool: ToolState = { ...incoming, ...(cards.get(String(incoming.toolCallId)) ?? {}) };
  // The whole of what he is asked about, not the card's cut copy.
  tool.rawInput = incoming.rawInput ?? tool.rawInput;
  const raw = commandOf(tool);
  const command = raw ? visible(raw) : undefined;
  const edits = !command && (["edit", "delete", "move"].includes(tool.kind || "") || /write|edit|delete|patch/i.test(tool.name || ""));
  const diff = edits ? (tool.diff ?? toolDiff(project, tool.rawInput, incoming.content ?? tool.content, false)) : null;
  const path = (tool.rawInput as { path?: unknown } | undefined)?.path;
  const answer = await asks.ask({
    kind: edits ? "edit" : "command",
    from: "main",
    title: edits ? "Change " + (typeof path === "string" ? path : "a file") + "?" : command ? "Run this command?" : "Allow " + oneLine(String(tool.title || tool.name || "this"), 80) + "?",
    ...(command ? { command } : {}),
    ...(diff ? { diff } : {}),
    ...(!command && !diff ? { detail: visible(oneLine(JSON.stringify(tool.rawInput ?? {}), 600)) } : {}),
    options: YES_NO,
    freeText: true,
  });
  if (answer.choice === null) return CANCELLED;
  if (answer.choice === "all") grant.all = true;
  if (answer.choice === "yes" || answer.choice === "all") return select(allow);
  // fx takes no words with a no, so they follow as a steering message.
  if (answer.text) say(answer.text);
  return reject ? select(reject) : CANCELLED;
}
