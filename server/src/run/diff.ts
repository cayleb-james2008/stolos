import fs from "node:fs";
import type { DiffLine, DiffPreview } from "../types.ts";
import { isSecretWorkspacePath, resolveWithin } from "../util.ts";

const MAX_LINES = 400;
const CONTEXT = 3;
const MAX_FILE = 512 * 1024;

/** A one-hunk preview: everything between the first and the last differing line. */
export function textDiff(file: string, before: string | null, after: string): DiffPreview {
  const a = before === null || before === "" ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === "" ? [] : after.replace(/\n$/, "").split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const removed = a.slice(head, a.length - tail);
  const added = b.slice(head, b.length - tail);
  const lines: DiffLine[] = [];
  if (removed.length || added.length) {
    const from = Math.max(0, head - CONTEXT);
    lines.push({ t: "hunk", text: "@@ line " + (head + 1) + " @@" });
    for (const text of a.slice(from, head)) lines.push({ t: "ctx", text });
    for (const text of removed) lines.push({ t: "del", text });
    for (const text of added) lines.push({ t: "add", text });
    for (const text of a.slice(a.length - tail, a.length - tail + CONTEXT)) lines.push({ t: "ctx", text });
  }
  return {
    path: file,
    additions: added.length,
    deletions: removed.length,
    lines: lines.slice(0, MAX_LINES),
    truncated: lines.length > MAX_LINES,
    created: before === null,
    changed: before !== after,
  };
}

function current(project: string, file: string): string | null | undefined {
  const abs = resolveWithin(project, file);
  if (!abs || isSecretWorkspacePath(project, abs)) return undefined;
  try {
    if (fs.statSync(abs).size > MAX_FILE) return undefined;
    return fs.readFileSync(abs, "utf8");
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

/** The diff of an edit tool: from fx's own diff content when it sends one, else from the arguments
 *  and the file as it is now, which is only right before the edit has run. */
export function toolDiff(project: string, rawInput: unknown, content: unknown, ran: boolean): DiffPreview | null {
  for (const item of Array.isArray(content) ? content : []) {
    const c = item as { type?: string; path?: unknown; oldText?: unknown; newText?: unknown } | null;
    if (c?.type === "diff" && typeof c.path === "string" && typeof c.newText === "string") {
      return textDiff(c.path, typeof c.oldText === "string" ? c.oldText : null, c.newText);
    }
  }
  const input = rawInput as Record<string, unknown> | null;
  if (ran || !input || typeof input !== "object") return null;
  const file = input.path ?? input.file_path;
  if (typeof file !== "string") return null;
  const now = current(project, file);
  if (now === undefined) return null;
  const next = input.content ?? input.contents;
  if (typeof next === "string") return textDiff(file, now, next);
  const from = input.old_string ?? input.oldText;
  const to = input.new_string ?? input.newText;
  if (typeof from === "string" && typeof to === "string" && now !== null && now.includes(from)) {
    return textDiff(file, now, now.replace(from, () => to));
  }
  return null;
}
