import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, resolveWithin } from "./util.ts";
import type { DiffLine, DiffPreview, ToolState } from "./types.ts";

const MAX_CELLS = 400_000;
const MAX_LINES = 600;
const MAX_PREVIEW_BYTES = 2_000_000;

export function splitLines(text: string): string[] {
  if (text === "") return [];
  const normalized = text.replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** LCS line diff. Falls back to replace-all when the inputs are too big. */
export function lineDiff(beforeText: string, afterText: string): { lines: DiffLine[]; additions: number; deletions: number; truncated: boolean } {
  const a = splitLines(beforeText);
  const b = splitLines(afterText);
  let additions = 0;
  let deletions = 0;
  let lines: DiffLine[] = [];
  let truncated = false;

  if (a.length === 0 && b.length === 0) return { lines, additions, deletions, truncated };

  if (a.length * b.length > MAX_CELLS || a.length > 4000 || b.length > 4000) {
    for (const l of a) {
      lines.push({ t: "del", text: l });
      deletions++;
    }
    for (const l of b) {
      lines.push({ t: "add", text: l });
      additions++;
    }
    if (lines.length > MAX_LINES) {
      const head = lines.slice(0, MAX_LINES - 60);
      const tail = lines.slice(-60);
      lines = [...head, { t: "hunk", text: `… ${lines.length - MAX_LINES} lines omitted …` }, ...tail];
      truncated = true;
    }
    return { lines, additions, deletions, truncated };
  }

  const n = a.length;
  const m = b.length;
  // dp[i][j] = LCS length of a[i:], b[j:]
  const dp = new Uint32Array((n + 1) * (m + 1));
  const w = m + 1;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) dp[i * w + j] = dp[(i + 1) * w + (j + 1)] + 1;
      else dp[i * w + j] = Math.max(dp[(i + 1) * w + j], dp[i * w + (j + 1)]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      lines.push({ t: "ctx", text: a[i] });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j] >= dp[i * w + (j + 1)]) {
      lines.push({ t: "del", text: a[i] });
      deletions++;
      i++;
    } else {
      lines.push({ t: "add", text: b[j] });
      additions++;
      j++;
    }
  }
  while (i < n) {
    lines.push({ t: "del", text: a[i] });
    deletions++;
    i++;
  }
  while (j < m) {
    lines.push({ t: "add", text: b[j] });
    additions++;
    j++;
  }
  if (lines.length > MAX_LINES) {
    // keep the beginning and end so users still see both sides of the change
    const head = lines.slice(0, MAX_LINES - 60);
    const tail = lines.slice(-60);
    lines = [...head, { t: "hunk", text: `… ${lines.length - MAX_LINES} lines omitted …` }, ...tail];
    truncated = true;
  }
  return { lines, additions, deletions, truncated };
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

export function toolPaths(rawInput: unknown): string | null {
  const r = asRecord(rawInput);
  if (!r) return null;
  for (const k of ["path", "file_path", "filePath", "target", "file", "filename"]) {
    const v = str(r[k]);
    if (v) return v;
  }
  return null;
}

export function toolCommand(rawInput: unknown): string {
  if (typeof rawInput === "string") return rawInput;
  const r = asRecord(rawInput);
  if (!r) return "";
  for (const k of ["command", "cmd", "script", "command_line", "input"]) {
    const v = str(r[k]);
    if (v) return v;
  }
  if (Array.isArray(r.command)) return (r.command as unknown[]).map(String).join(" ");
  if (Array.isArray(r.argv)) return (r.argv as unknown[]).map(String).join(" ");
  if (Array.isArray(r.commands)) return (r.commands as unknown[]).map(String).join(" && ");
  return "";
}

/** Guess the post-edit content from a tool input. Returns null when the input isn't a recognized edit. */
export function predictAfter(before: string, rawInput: unknown): string | null {
  const r = asRecord(rawInput);
  if (!r) return null;
  for (const k of ["content", "contents"]) {
    const v = str(r[k]);
    if (v !== undefined) return v;
  }
  const pairs: Array<[string, string]> = [
    ["old_string", "new_string"],
    ["oldText", "newText"],
    ["oldString", "newString"],
    ["old_str", "new_str"],
    ["search", "replace"],
    ["target", "replacement"],
  ];
  for (const [ok, nk] of pairs) {
    const o = str(r[ok]);
    const n = str(r[nk]);
    if (o !== undefined && n !== undefined) {
      const idx = before.indexOf(o);
      if (idx < 0) return null;
      return before.slice(0, idx) + n + before.slice(idx + o.length);
    }
  }
  if (Array.isArray(r.edits)) {
    let acc = before;
    for (const e of r.edits) {
      const after = predictAfter(acc, e);
      if (after === null) return null;
      acc = after;
    }
    return acc;
  }
  if (str(r.text) !== undefined && str(r.path ?? r.file_path)) return str(r.text)!;
  return null;
}

export function previewForTool(
  projectRoot: string,
  tool: Pick<ToolState, "name" | "kind" | "rawInput" | "rawOutput">,
  onBefore?: (abs: string, beforeBytes: Buffer | null, existed: boolean) => void,
): DiffPreview | null {
  const input = asRecord(tool.rawInput);
  if (!input) return null;
  const rel = toolPaths(input);
  if (!rel) return null;
  const abs = resolveWithin(projectRoot, rel);
  if (!abs) return null;
  if (isSecretWorkspacePath(projectRoot, abs) || isSecretWorkspacePath(projectRoot, path.resolve(projectRoot, rel))) return null;
  let before = "";
  let beforeBytes: Buffer | null = null;
  let existed = false;
  try {
    const st = fs.statSync(abs);
    if (st.isFile()) {
      if (st.size > MAX_PREVIEW_BYTES) return null;
      beforeBytes = fs.readFileSync(abs);
      before = beforeBytes.toString("utf8");
      existed = true;
    }
  } catch {
    before = "";
    beforeBytes = null;
  }
  onBefore?.(abs, beforeBytes, existed);
  let after: string | null = predictAfter(before, input);
  if (after === null) {
    // delete tools: an absent after-content with a delete kind clears the file
    if (tool.kind === "delete") after = "";
    else return null;
  }
  const d = lineDiff(before, after);
  return {
    path: path.relative(projectRoot, abs) || rel,
    additions: d.additions,
    deletions: d.deletions,
    lines: d.lines,
    truncated: d.truncated,
    created: !existed,
    changed: !existed || before !== after,
  };
}
