// One step of an agent in OpenCode, in the shape Stolos draws steps in.
import { inWords } from "../../../opencode/gui/commands.ts";
import { hisAnswer } from "../../../opencode/gui/words.ts";
import type { DiffPreview, FileStatus, ToolState } from "./shapes.ts";

const KINDS: Record<string, string> = {
  read: "read", glob: "search", grep: "search", list: "search", search: "search", codesearch: "search",
  edit: "edit", write: "edit", patch: "edit", apply_patch: "edit", multiedit: "edit",
  shell: "execute", bash: "execute", webfetch: "fetch", websearch: "fetch", fetch: "fetch",
};
const STATES: Record<string, string> = { streaming: "pending", pending: "pending", running: "in_progress", completed: "completed", error: "failed", failed: "failed" };
/** Shown as a helper, a question or a plan of its own. */
const ELSEWHERE = new Set(["question", "subagent", "task", "todowrite"]);
const TEXT_MAX = 6_000;
const LINES_MAX = 400;

export const clip = (text: string, max = TEXT_MAX): string => (text.length > max ? text.slice(0, max) + "\n…" : text);
export const oneLine = (text: string, max = 90): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? line.slice(0, max - 1) + "…" : line;
};
const obj = (v: unknown): Record<string, any> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, any>) : {});
const pathIn = (input: Record<string, any>): string => [input.path, input.filePath, input.file_path, input.file].find((v) => typeof v === "string" && v) ?? "";

/** A tool's own name as words: "blender.get_scene_info" is "Blender: get scene info". */
function spoken(name: string, input: Record<string, any>): string {
  if (name === "execute") return "Ran a script";
  if (name === "skill") return "Opened the skill " + oneLine(String(input.id ?? input.name ?? ""), 40);
  const parts = name.replace(/^mcp__/, "").split(/\.|__/).map((p) => p.replace(/[_-]+/g, " ").trim()).filter(Boolean);
  const last = parts.pop() ?? "a tool";
  const text = (parts.length ? parts.join(" ") + ": " : "") + last;
  return text[0]!.toUpperCase() + text.slice(1);
}

/** A unified patch as the lines the screen colours. */
export function patchLines(patch: string): { lines: DiffPreview["lines"]; truncated: boolean } {
  const lines: DiffPreview["lines"] = [];
  let inside = false;
  for (const line of patch.split("\n")) {
    if (/^(Index: |diff --git )/.test(line)) inside = false;
    else if (line.startsWith("@@")) inside = Boolean(lines.push({ t: "hunk", text: line }));
    else if (!inside || line.startsWith("\\")) continue;
    else if (lines.length >= LINES_MAX) return { lines, truncated: true };
    else if (line.startsWith("+")) lines.push({ t: "add", text: line.slice(1) });
    else if (line.startsWith("-")) lines.push({ t: "del", text: line.slice(1) });
    else lines.push({ t: "ctx", text: line.slice(1) });
  }
  while (lines.at(-1)?.t === "ctx" && !lines.at(-1)!.text) lines.pop();
  return { lines, truncated: false };
}

export const diffOf = (file: FileStatus): DiffPreview => ({ path: file.file, additions: file.additions ?? 0, deletions: file.deletions ?? 0, ...patchLines(file.patch ?? ""), created: file.status === "added", changed: true });

/** The files a step says it changed, or a question about one that it would. */
export const filesIn = (metadata: unknown): FileStatus[] => {
  const files = obj(metadata).files;
  return Array.isArray(files) ? files.filter((f) => f && typeof f.file === "string" && typeof f.patch === "string") : [];
};
export const filesOf = (part: any): FileStatus[] => filesIn(part?.state?.metadata);

/** What several steps did to the same files, as one change of each. */
export function joined(files: FileStatus[]): FileStatus[] {
  const all = new Map<string, FileStatus>();
  for (const f of files) {
    const had = all.get(f.file);
    all.set(f.file, had ? { ...f, status: f.status === "deleted" ? f.status : had.status, additions: (had.additions ?? 0) + (f.additions ?? 0), deletions: (had.deletions ?? 0) + (f.deletions ?? 0), patch: had.patch + "\n" + f.patch } : f);
  }
  return [...all.values()];
}

/** He said no to this step, or something else first: it did not fail, and what stands there are his words. */
function declined(step: ToolState | undefined, said: any[]): boolean {
  const his = step?.status === "failed" ? hisAnswer(said.map((c) => c.text).join("\n")) : null;
  if (his) Object.assign(step!, { refused: his.no ? "no" : "words", content: his.words ? [{ type: "text", text: his.words }] : [] });
  return Boolean(his);
}

function one(id: string, name: string, raw: unknown, status: unknown, content: unknown[], diff: FileStatus | undefined): ToolState | null {
  const base = name.split(/\.|__/).pop()!;
  if (ELSEWHERE.has(base)) return null;
  const input = obj(raw);
  const kind = KINDS[base];
  const kept: Record<string, unknown> = {};
  for (const key of ["command", "pattern", "query", "url", "description", "id", "name"]) if (typeof input[key] === "string") kept[key] = clip(input[key], 2_000);
  const file = pathIn(input);
  if (file) kept.path = file;
  if (name === "execute" && typeof input.code === "string") content = [{ type: "text", text: clip(input.code, 2_000) }, ...content];
  return {
    toolCallId: id, name, title: spoken(name, input), ...(kind ? { kind } : {}), status: STATES[String(status)] ?? "in_progress",
    rawInput: kept, content, ...(diff && kind === "edit" ? { diff: diffOf(diff) } : {}),
  };
}

/** What one tool call comes to. A script of his agents is the steps it took, not the script. */
export function stepsOf(part: any): ToolState[] {
  const state = obj(part?.state);
  const name = String(part?.name ?? "");
  const said: any[] = (Array.isArray(state.content) ? state.content : []).filter((c) => c?.type === "text" && c.text).map((c) => ({ type: "text", text: clip(String(c.text)) }));
  if (state.status === "error" && state.error?.message) said.push({ type: "text", text: clip(String(state.error.message)) });
  const files = filesOf(part);
  const inner = obj(state.metadata).toolCalls;
  if (name === "execute" && Array.isArray(inner) && inner.length) {
    const edits = [...files];
    let first = true;
    const steps = inner.flatMap((call, i) => {
      const at = edits.findIndex((f) => pathIn(obj(call?.input)).endsWith(f.file));
      // The first takes the place of the script itself, which is shown until it is known what it does.
      const step = one(part.id + (first ? "" : "." + i), String(call?.tool ?? ""), call?.input, call?.status, [], at >= 0 ? edits.splice(at, 1)[0] : undefined);
      first &&= !step;
      return step ? [step] : [];
    });
    if (declined(steps.findLast((s) => s.status === "failed"), said)) return steps;
    // What the script gave back belongs to its last step; a script that failed says so there.
    const last = steps.at(-1);
    if (last) Object.assign(last, { content: said }, state.status === "error" ? { status: "failed" } : {});
    return steps;
  }
  const step = one(String(part?.id), name, state.input, state.status, said, files[0]);
  declined(step ?? undefined, said);
  return step ? [step] : [];
}

const base = (p: string): string => p.replace(/\/+$/, "").split("/").pop() || p;

/** One step in a few words, for a helper's row and its own list. */
export function lineOf(step: ToolState, now: boolean): string {
  if (step.refused) {
    const { refused, ...asked } = step;
    return (refused === "no" ? "You said no to: " : "Has not run yet: ") + lineOf(asked, true).replace(/^./, (c) => c.toLowerCase());
  }
  const input = obj(step.rawInput);
  const file = base(String(input.path ?? ""));
  if (step.kind === "read") return (now ? "Reading " : "Read ") + (file || "a file");
  if (step.kind === "edit") return (now ? "Editing " : "Changed ") + (file || "a file");
  if (step.kind === "search") return (now ? "Searching for " : "Searched for ") + oneLine(String(input.pattern ?? input.query ?? "something"));
  if (step.kind === "execute") return inWords(String(input.command ?? ""), now);
  if (step.kind === "fetch") return (now ? "Looking up " : "Looked up ") + oneLine(String(input.url ?? input.query ?? "a page"));
  return step.title ?? "Working";
}