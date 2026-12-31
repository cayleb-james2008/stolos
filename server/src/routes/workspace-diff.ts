// What changed in one file since the last commit, for the Git drawer. The committed text is read straight out of
// the repository and compared outside it, so nothing the project's git settings name is ever run.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { DiffLine, DiffPreview } from "../types.ts";

const MAX_BYTES = 512 * 1024;
const MAX_LINES = 400;
export const GIT_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH, LC_ALL: "C", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_ATTR_NOSYSTEM: "1",
  GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_LITERAL_PATHSPECS: "1", GIT_TERMINAL_PROMPT: "0",
};

function git(cwd: string, args: string[], input?: Buffer): Promise<{ code: number; out: Buffer }> {
  return new Promise((resolve) => {
    const child = execFile("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.attributesFile=/dev/null", ...args],
      { cwd, env: GIT_ENV, encoding: "buffer", timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
      (error, out) => resolve({ code: error ? (typeof error.code === "number" ? error.code : -1) : 0, out }));
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
  });
}

/** The file as it was at the last commit: null when it was not there, undefined when it is too big to show. */
async function committed(root: string, rel: string): Promise<Buffer | null | undefined> {
  const object = "HEAD:./" + rel;
  const size = await git(root, ["cat-file", "-s", object]);
  if (size.code) return null;
  if (Number(size.out.toString()) > MAX_BYTES) return undefined;
  const blob = await git(root, ["cat-file", "blob", object]);
  return blob.code ? undefined : blob.out;
}

function now(abs: string): Buffer | null | undefined {
  try {
    const stat = fs.statSync(abs);
    return stat.isFile() && stat.size <= MAX_BYTES ? fs.readFileSync(abs) : undefined;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? null : undefined;
  }
}

export async function fileDiff(root: string, abs: string, rel: string): Promise<DiffPreview> {
  const before = await committed(root, rel);
  const after = now(abs);
  const preview: DiffPreview = { path: rel, additions: 0, deletions: 0, lines: [], truncated: false, created: before === null, changed: true };
  const say = (text: string): DiffPreview => ({ ...preview, lines: [{ t: "hunk", text }] });
  if (before === undefined || after === undefined) return say("This file is too big to show here, or it is not a plain file.");
  if (before?.includes(0) || after?.includes(0)) return say("This file is not text, so there are no lines to show.");
  // Two files side by side in an empty folder of their own: no repository there, so none of its settings apply.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "stolos-diff-"));
  try {
    fs.writeFileSync(path.join(folder, "before"), before ?? "");
    fs.writeFileSync(path.join(folder, "after"), after ?? "");
    const { out } = await git(folder, ["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--no-color", "-U3", "before", "after"]);
    let inHunk = false;
    for (const line of out.toString("utf8").split("\n").slice(0, -1)) {
      const mark = line[0];
      const t: DiffLine["t"] | null = line.startsWith("@@") ? "hunk" : !inHunk ? null : mark === "+" ? "add" : mark === "-" ? "del" : mark === " " ? "ctx" : null;
      if (!t) continue;
      inHunk = true;
      if (t === "add") preview.additions++;
      if (t === "del") preview.deletions++;
      // git's "@@ -3,7 +3,8 @@" says nothing to him: where the change starts does.
      const text = t === "hunk" ? "line " + Math.max(1, Number(/\+(\d+)/.exec(line)?.[1])) : line.slice(1).replace(/\r$/, "");
      if (preview.lines.length < MAX_LINES) preview.lines.push({ t, text });
      else preview.truncated = true;
    }
    return preview;
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}