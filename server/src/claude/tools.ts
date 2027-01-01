// Claude Code's tools under the names Stolos knows from fx, so that cards, evidence, helpers and history need not care
// which of the two did the work.
import path from "node:path";
import { textDiff } from "../run/diff.ts";
import type { DiffLine, DiffPreview } from "../types.ts";

export type Call = { id: string; tool: string; input: Record<string, any>; helper?: string };
type Update = Record<string, unknown>;

const NAMES: Record<string, [name: string, kind: string]> = {
  Bash: ["shell", "execute"],
  Read: ["read_file", "read"],
  Write: ["write_file", "edit"],
  Edit: ["edit_file", "edit"],
  WebSearch: ["web_search", "fetch"],
  WebFetch: ["web_fetch", "fetch"],
  Skill: ["skill", "other"],
  Agent: ["subagent", "other"],
  Task: ["subagent", "other"],
  SendMessage: ["subagent", "other"],
};
const DOOR = "mcp__stolos__";
const MAX_LINES = 400;
// What a card keeps of an answer. Whole files would fill the log; a command's end says how it went.
const CARD_TEXT = 2000;
const CARD_OUTPUT = 8000;

export const isHelper = (tool: string): boolean => NAMES[tool]?.[0] === "subagent";

/** A file of the project by its short name, as fx gives it. */
export function shown(project: string, file: unknown): string | undefined {
  if (typeof file !== "string") return undefined;
  const short = path.relative(project, file);
  return short && !short.startsWith("..") && !path.isAbsolute(short) ? short : file;
}

function inputOf({ tool, input, helper }: Call, project: string): Record<string, unknown> {
  if (isHelper(tool)) return { action: "message", agent: helper, profile: input.subagent_type, message: input.prompt ?? input.message };
  const { file_path, ...rest } = input;
  return file_path === undefined ? input : { path: shown(project, file_path), ...rest };
}

/** The card of a call as it starts. */
export function callUpdate(call: Call, project: string): Update {
  const own = call.tool.startsWith(DOOR) ? call.tool.slice(DOOR.length) : "";
  const [name, kind] = own ? ["mcp_stolos_" + own, "other"] : NAMES[call.tool] ?? [call.tool, "other"];
  const title = own || (call.tool === "Skill" ? "Using the skill " + String(call.input.skill ?? "") : call.tool);
  return { sessionUpdate: "tool_call", toolCallId: call.id, name, kind, title, status: "pending", rawInput: inputOf(call, project) };
}

type Hunk = { newStart: number; lines: string[] };

/** The change as Claude Code made it, not as it was planned. */
function madeDiff(file: string, made: any): DiffPreview | undefined {
  if (!Array.isArray(made?.structuredPatch)) return undefined;
  if (made.originalFile === null && typeof made.content === "string") return textDiff(file, null, made.content);
  const lines: DiffLine[] = [];
  let additions = 0;
  let deletions = 0;
  for (const hunk of made.structuredPatch as Hunk[]) {
    lines.push({ t: "hunk", text: "@@ line " + hunk.newStart + " @@" });
    for (const line of hunk.lines) {
      const t = line[0] === "+" ? "add" : line[0] === "-" ? "del" : "ctx";
      if (line[0] === "\\") continue; // "No newline at end of file"
      if (t === "add") additions++;
      if (t === "del") deletions++;
      lines.push({ t, text: line.slice(1) });
    }
  }
  return { path: file, additions, deletions, lines: lines.slice(0, MAX_LINES), truncated: lines.length > MAX_LINES, created: false, changed: additions + deletions > 0 };
}

export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((part) => (part?.type === "text" ? String(part.text) : part?.type === "image" ? "(a picture)" : "")).filter(Boolean).join("\n");
}

const start = (text: string, max: number) => (text.length > max ? text.slice(0, max) + "…" : text);
const end = (text: string, max: number) => (text.length > max ? "…" + text.slice(-max) : text);

/** The card of a call as it ends. `made` is Claude Code's own record of what the tool did; `whole` is the full output
 *  of a command, for reading test results from. */
export function resultUpdate(call: Call, result: { content?: unknown; is_error?: boolean }, made: any, project: string, whole?: string): Update {
  const failed = result.is_error === true;
  // Claude Code tells the model at length what a stop means; the card says it in his words.
  const text = textOf(result.content).replace(/^The user doesn't want to proceed with this tool use\.[\s\S]*/, "Stopped before it finished.")
    .replace(/^<tool_use_error>(?:Error: )?([\s\S]*)<\/tool_use_error>$/, "$1");
  const update = (more: Update, said: string): Update => ({
    sessionUpdate: "tool_call_update", toolCallId: call.id, status: failed ? "failed" : "completed", content: [{ type: "content", content: { type: "text", text: said } }], ...more,
  });
  if (call.tool === "Bash") {
    const exit = failed ? /^Exit code (\d+)/.exec(text)?.[1] : "0";
    const late = failed && /^Exit code \d+\s+Command timed out after/.test(text);
    const output = whole ?? text;
    return update({ output, ...(late ? { rawOutput: { timed_out: true } } : exit === undefined ? {} : { rawOutput: { exit_code: Number(exit) } }) }, end(output, CARD_OUTPUT));
  }
  if (isHelper(call.tool)) {
    const output = textOf(made?.content) || textOf(made?.inlineHandback?.content) || text;
    return update({}, "Subagent report\n" + JSON.stringify({ outcome: failed ? "failed" : "completed", output }));
  }
  if (call.tool === "Write" || call.tool === "Edit") {
    const diff = failed ? undefined : madeDiff(shown(project, call.input.file_path) ?? "", made);
    return update(diff ? { diff } : {}, start(text, CARD_TEXT));
  }
  return update({}, start(text, call.tool === "Read" ? 200 : CARD_TEXT));
}