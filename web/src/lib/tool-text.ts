// Turning a tool card into words a person can read.
import { withoutFolder } from "../../../opencode/gui/commands.ts";
import type { ToolState } from "./types.ts";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

function field(input: unknown, keys: string[]): string {
  const r = rec(input);
  for (const k of keys) if (typeof r[k] === "string" && r[k]) return r[k] as string;
  return "";
}

export function commandOf(tool: ToolState): string {
  const c = rec(tool.rawInput).command;
  if (Array.isArray(c)) return c.join(" ");
  return field(tool.rawInput, ["command", "cmd"]);
}

export function pathOf(tool: ToolState): string {
  const direct = field(tool.rawInput, ["path", "file_path", "filePath", "file"]);
  if (direct) return direct;
  const loc = rec(tool.locations?.[0]).path;
  return typeof loc === "string" ? loc : tool.diff?.path || "";
}

export function outputOf(tool: ToolState): string {
  const parts: string[] = [];
  const raw = tool.rawOutput;
  if (typeof raw === "string") parts.push(raw);
  else for (const k of ["stdout", "stderr", "output", "text", "result"]) {
    const v = rec(raw)[k];
    if (typeof v === "string") parts.push(v);
  }
  if (!parts.length) {
    for (const c of tool.content ?? []) {
      const inner = rec(rec(c).content).text ?? rec(c).text;
      if (typeof inner === "string") parts.push(inner);
    }
  }
  return parts.join("\n").trim();
}

const WANTED: Record<string, string> = { Running: "run", Editing: "change", Deleting: "delete", Moving: "move", Reading: "read" };
/** It did not run for what he said. One that ran after all was asked about again. */
export const refused = (tool: ToolState): boolean => Boolean(tool.refused) && tool.status !== "completed";

export type StepKind = "read" | "search" | "change" | "command" | "web" | "other";

export function stepKind(tool: ToolState): StepKind {
  switch (tool.kind) {
    case "read":
      return "read";
    case "search":
      return "search";
    case "edit":
    case "delete":
    case "move":
      return "change";
    case "execute":
      return "command";
    case "fetch":
      return "web";
    default:
      return commandOf(tool) ? "command" : "other";
  }
}

const baseName = (p: string): string => p.replace(/\/+$/, "").split("/").pop() || p;
const clip = (s: string, n = 80): string => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const oneLine = (s: string): string => clip(s.replace(/\s+/g, " ").trim());

/** The words for one step, as it happens ("Running npm test") or afterwards ("Ran npm test"). */
export function stepWords(tool: ToolState, now: boolean): string {
  if (refused(tool)) return stepWords({ ...tool, refused: undefined }, true).replace(/^(Running|Editing|Deleting|Moving|Reading)/, (word) => "Wanted to " + WANTED[word]);
  const path = pathOf(tool);
  const file = path ? baseName(path) : "";
  switch (stepKind(tool)) {
    case "read":
      return (now ? "Reading " : "Read ") + (file || "a file");
    case "search": {
      const q = field(tool.rawInput, ["pattern", "query", "regex"]);
      return (now ? "Searching" : "Searched") + (q ? " for " + oneLine(q) : " the project");
    }
    case "change": {
      const verb = tool.kind === "delete" ? (now ? "Deleting " : "Deleted ") : tool.kind === "move" ? (now ? "Moving " : "Moved ") : now ? "Editing " : "Changed ";
      return verb + (file || "a file");
    }
    case "command":
      return (now ? "Running " : "Ran ") + (oneLine(withoutFolder(commandOf(tool))) || "a command");
    case "web":
      return (now ? "Looking up " : "Looked up ") + (oneLine(field(tool.rawInput, ["url", "query"])) || "a page");
    default:
      return oneLine(tool.title || tool.name || "Working");
  }
}

export const plural = (n: number, one: string, many = one + "s"): string => n + " " + (n === 1 ? one : many);

/** "1 min 13 s". It stays on one line wherever it stands. */
export function duration(ms: number): string {
  const all = (...parts: (string | number)[]) => parts.join("\u00a0");
  if (ms > 0 && ms < 950) return all(Math.max(0.1, ms / 1000).toFixed(1), "s");
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return all(s, "s");
  const m = Math.floor(s / 60);
  return m < 60 ? all(m, "min", s % 60, "s") : all(Math.floor(m / 60), "h", m % 60, "min");
}

/** A running clock: 0:48, 12:05, 1:02:33. */
export function ticking(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  const m = Math.floor(s / 60);
  return m < 60 ? m + ":" + two(s % 60) : Math.floor(m / 60) + ":" + two(m % 60) + ":" + two(s % 60);
}

/** "Read 4 files, changed 2, ran 3 commands, 38 s". While it works (`over` is false) only commands that have ended count:
 *  one may still wait for his yes. Nothing to tell yet is "". */
export function workSummary(steps: ToolState[], ms: number, over = true): string {
  const read = new Set<string>();
  const changed = new Set<string>();
  let commands = 0, searches = 0, web = 0, other = 0, noes = 0;
  for (const t of steps) {
    const kind = stepKind(t);
    if (refused(t)) noes += Number(t.refused === "no");
    else if (kind === "read") read.add(pathOf(t) || t.toolCallId);
    else if (kind === "change") {
      // Not while it waits for his yes, and not after a no.
      if (t.status === "completed") changed.add(pathOf(t) || t.toolCallId);
    }
    else if (kind === "command") {
      if (over || t.status === "completed" || t.status === "failed") commands++;
    }
    else if (kind === "search") searches++;
    else if (kind === "web") web++;
    else other++;
  }
  const out: string[] = [];
  if (read.size) out.push("read " + plural(read.size, "file"));
  if (changed.size) out.push("changed " + (out.length ? changed.size : plural(changed.size, "file")));
  if (commands) out.push("ran " + plural(commands, "command"));
  if (searches) out.push("searched " + (searches === 1 ? "once" : searches + " times"));
  if (web) out.push("looked up " + plural(web, "page"));
  if (other) out.push(plural(other, "other step"));
  if (noes) out.push("you said no " + (noes === 1 ? "once" : noes + " times"));
  if (out.length && ms >= 1000) out.push(duration(ms));
  const text = out.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
