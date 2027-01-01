// Strictly read-only workspace file tree, file viewer & git status routes with traversal & secret-file protection.
import { execFile } from "node:child_process";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { promisify } from "node:util";
import { fileNames } from "../file-names.ts";
import { decodeParam, sendJson } from "../http-io.ts";
import type { Runs } from "../run/runs.ts";
import { isSecretFolder, isSecretPath } from "../secret-files.ts";
import type { Store } from "../store.ts";
import { isSecretWorkspacePath, isSecretWorkspaceRoot, resolveWithin } from "../util.ts";
import { fileDiff, GIT_ENV } from "./workspace-diff.ts";

const execFileAsync = promisify(execFile);
const MAX_TREE_ENTRIES = 500;
const MAX_READ_BYTES = 256 * 1024;
const GIT_TIMEOUT_MS = 5000;

type TreeEntry = {
  name: string;
  path: string;
  kind: "dir" | "file";
  masked: boolean;
  size?: number;
};

type GitFile = {
  path: string;
  code: string;
  status: "added" | "modified" | "deleted" | "renamed" | "untracked";
  staged: boolean;
  masked: boolean;
};

const toPosix = (rel: string): string => rel.split(path.sep).join("/");

function resolveWorkspace(store: Store, id: string): { root: string } | { status: number; error: string } {
  const session = store.getSession(id);
  if (!session || session.hidden) return { status: 404, error: "Unknown session" };
  const candidates = [store.getProject(session.projectId)?.path].filter((p): p is string => Boolean(p));
  for (const folder of candidates) {
    if (isSecretWorkspaceRoot(folder)) continue;
    try {
      if (fs.statSync(folder).isDirectory()) return { root: fs.realpathSync(folder) };
    } catch {}
  }
  return { status: 404, error: "The project's folder was not found" };
}

function isMaskedEntry(root: string, abs: string, lexicalRel: string, isDir: boolean): boolean {
  const resolvedRel = toPosix(path.relative(root, abs));
  for (const rel of [lexicalRel, resolvedRel]) {
    if (!rel || rel === ".") continue;
    const parts = rel.split("/").filter(Boolean);
    if (parts.some((seg) => seg === ".git")) return true;
    if (isDir && parts.some((seg) => {
      const low = seg.toLowerCase();
      return low === ".env" || low.startsWith(".env") || isSecretFolder(seg);
    })) return true;
    if (isSecretPath(rel)) return true;
  }
  return isSecretWorkspacePath(root, abs) || isSecretWorkspacePath(root, path.resolve(root, lexicalRel));
}

function listTree(root: string, rawDir: string): [number, unknown] {
  if (rawDir.includes("\0")) return [400, { error: "Bad directory path" }];
  const abs = resolveWithin(root, rawDir || ".");
  if (!abs) return [403, { error: "That is outside the project" }];
  const relDir = toPosix(path.relative(root, abs));
  const normDir = relDir === "." ? "" : relDir;
  if (normDir && isMaskedEntry(root, abs, rawDir, true)) {
    return [200, { dir: normDir, masked: true, truncated: false, entries: [] }];
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    return [404, { error: "Folder not found" }];
  }
  if (!stat.isDirectory()) return [400, { error: "Path is not a folder" }];
  let dirents: fs.Dirent[];
  try {
    dirents = fs.readdirSync(abs, { withFileTypes: true });
  } catch {
    return [403, { error: "Cannot read folder" }];
  }
  const entries: TreeEntry[] = [];
  for (const d of dirents) {
    if (d.name === ".git") continue;
    const rawChild = path.join(abs, d.name);
    const confined = resolveWithin(root, rawChild);
    if (!confined) continue;
    let isDir = d.isDirectory();
    let isFile = d.isFile();
    if (d.isSymbolicLink()) {
      try {
        const st = fs.statSync(confined);
        isDir = st.isDirectory();
        isFile = st.isFile();
      } catch {
        continue;
      }
    }
    if (!isDir && !isFile) continue;
    const entryRel = normDir ? normDir + "/" + d.name : d.name;
    const masked = isMaskedEntry(root, confined, entryRel, isDir);
    if (masked) {
      entries.push({ name: d.name, path: entryRel, kind: isDir ? "dir" : "file", masked: true });
      continue;
    }
    let size: number | undefined;
    if (isFile) {
      try {
        size = fs.statSync(confined).size;
      } catch {}
    }
    entries.push({ name: d.name, path: entryRel, kind: isDir ? "dir" : "file", masked: false, ...(size !== undefined ? { size } : {}) });
  }
  // What programs keep for themselves, with a dot before its name, comes after what he made.
  const own = (e: { name: string }) => Number(e.name.startsWith("."));
  entries.sort((a, b) => own(a) - own(b) || Number(a.kind !== "dir") - Number(b.kind !== "dir") || a.name.localeCompare(b.name));
  const truncated = entries.length > MAX_TREE_ENTRIES;
  return [200, { dir: normDir, masked: false, truncated, entries: entries.slice(0, MAX_TREE_ENTRIES) }];
}

function readWorkspaceFile(root: string, rawPath: string): [number, unknown] {
  if (!rawPath || rawPath.includes("\0")) return [400, { error: "Missing file path" }];
  const abs = resolveWithin(root, rawPath);
  if (!abs) return [403, { error: "That is outside the project" }];
  const rel = toPosix(path.relative(root, abs));
  const lexicalRel = toPosix(path.relative(root, path.resolve(root, rawPath)));
  if (!rel || rel === ".") return [400, { error: "Path is a folder" }];
  if (isMaskedEntry(root, abs, lexicalRel, false)) {
    return [200, { path: rel, masked: true, binary: false, truncated: false, size: 0, content: null, message: "Hidden to protect secrets and keys." }];
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(abs);
  } catch {
    return [404, { error: "File not found" }];
  }
  if (stat.isDirectory()) return [400, { error: "Path is a folder" }];
  const toRead = Math.min(stat.size, MAX_READ_BYTES);
  const buf = Buffer.alloc(toRead);
  let bytesRead = 0;
  const fd = fs.openSync(abs, "r");
  try {
    if (toRead > 0) bytesRead = fs.readSync(fd, buf, 0, toRead, 0);
  } finally {
    fs.closeSync(fd);
  }
  const slice = buf.subarray(0, bytesRead);
  const sample = slice.subarray(0, Math.min(slice.length, 8192));
  if (sample.includes(0)) {
    return [200, { path: rel, masked: false, binary: true, truncated: false, size: stat.size, content: null }];
  }
  return [200, { path: rel, masked: false, binary: false, truncated: stat.size > MAX_READ_BYTES, size: stat.size, content: slice.toString("utf8") }];
}

function gitDiff(root: string, rawPath: string): [number, unknown] | Promise<[number, unknown]> {
  if (!rawPath || rawPath.includes("\0")) return [400, { error: "Missing file path" }];
  const abs = resolveWithin(root, rawPath);
  if (!abs) return [403, { error: "That is outside the project" }];
  const lexicalRel = toPosix(path.relative(root, path.resolve(root, rawPath)));
  if (!lexicalRel) return [400, { error: "Path is a folder" }];
  if (isMaskedEntry(root, abs, lexicalRel, false)) {
    return [200, { path: lexicalRel, additions: 0, deletions: 0, truncated: false, created: false, changed: true, lines: [{ t: "hunk", text: "Hidden to protect secrets and keys." }] }];
  }
  return fileDiff(root, abs, lexicalRel).then((diff): [number, unknown] => [200, diff]);
}

function parseGitStatus(output: string, root: string): { branch: string | null; ahead: number; behind: number; files: GitFile[] } {
  const lines = output.split(/\r?\n/).filter(Boolean);
  let branch: string | null = null;
  let ahead = 0;
  let behind = 0;
  const files: GitFile[] = [];
  for (const line of lines) {
    if (line.startsWith("## ")) {
      const head = line.slice(3);
      const aheadMatch = /ahead (\d+)/.exec(head);
      const behindMatch = /behind (\d+)/.exec(head);
      if (aheadMatch) ahead = Number(aheadMatch[1]);
      if (behindMatch) behind = Number(behindMatch[1]);
      const noCommits = /^No commits yet on (.+)$/.exec(head);
      branch = (noCommits ? noCommits[1] : head.split("...")[0]!.split(" [")[0]!).trim() || null;
      continue;
    }
    if (line.length < 4) continue;
    const x = line[0]!;
    const y = line[1]!;
    const code = x + y;
    const raw = line.slice(3).trim();
    const filePath = raw.includes(" -> ") ? raw.split(" -> ").pop()! : raw;
    const clean = filePath.replace(/^"|"$/g, "");
    const status: GitFile["status"] =
      code === "??" ? "untracked"
        : x === "R" || y === "R" ? "renamed"
        : x === "D" || y === "D" ? "deleted"
        : x === "A" ? "added"
        : "modified";
    const abs = resolveWithin(root, clean);
    const masked = abs ? isMaskedEntry(root, abs, clean, false) : isSecretPath(clean);
    files.push({ path: clean, code, status, staged: x !== " " && x !== "?", masked });
  }
  return { branch, ahead, behind, files };
}

async function gitStatus(root: string): Promise<[number, unknown]> {
  const run = (args: string[]) =>
    execFileAsync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", ...args], { cwd: root, env: GIT_ENV, timeout: GIT_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 });
  try {
    // A project can be a folder inside a repository: its own files only, named from its own folder.
    const prefix = (await run(["rev-parse", "--show-prefix"])).stdout.replace(/\n$/, "");
    const { stdout } = await run(["status", "--porcelain=v1", "-b", "--", "."]);
    // Only the start of a path: a folder further in may have the same name.
    const inside = (name: string) => {
      const quote = name.startsWith('"') ? '"' : "";
      return name.startsWith(quote + prefix) ? quote + name.slice(quote.length + prefix.length) : name;
    };
    const own = stdout.split("\n").map((line) => (line.startsWith("## ") || !prefix ? line : line.slice(0, 3) + line.slice(3).split(" -> ").map(inside).join(" -> "))).join("\n");
    return [200, { isRepo: true, ...parseGitStatus(own, root) }];
  } catch {
    return [200, { isRepo: false, branch: null, ahead: 0, behind: 0, files: [] }];
  }
}

/** A file that may be named to him: there, in the project, and neither it nor a folder above it secret. */
function mayName(root: string, rel: string): boolean {
  if (rel.split("/").slice(0, -1).some((seg) => seg.toLowerCase().startsWith(".env") || isSecretFolder(seg))) return false;
  const abs = resolveWithin(root, rel);
  if (!abs || isMaskedEntry(root, abs, rel, false)) return false;
  try {
    return fs.statSync(abs).isFile();
  } catch {
    return false;
  }
}

async function filesByName(store: Store, id: string | null, query: string): Promise<[number, unknown]> {
  const folder = id ? store.getProject(id)?.path : undefined;
  if (!folder || isSecretWorkspaceRoot(folder)) return [404, { error: "Unknown project" }];
  try {
    const root = fs.realpathSync(folder);
    return [200, { files: await fileNames(root, query.slice(0, 200), (rel) => mayName(root, rel)) }];
  } catch {
    return [200, { files: [] }];
  }
}

export function createWorkspaceRoutes({ store }: { runs: Runs; store: Store }) {
  return async (_req: http.IncomingMessage, res: http.ServerResponse, method: string, url: URL, parts: string[]): Promise<boolean> => {
    if (parts[0] === "api" && parts[1] === "projects" && parts[3] === "files" && parts.length === 4 && method === "GET") {
      sendJson(res, ...(await filesByName(store, decodeParam(parts[2]!), url.searchParams.get("q") ?? "")));
      return true;
    }
    if (parts[0] !== "api" || parts[1] !== "sessions" || parts.length !== 5) return false;
    const isFiles = parts[3] === "files" && (parts[4] === "tree" || parts[4] === "read");
    const isGit = parts[3] === "git" && (parts[4] === "status" || parts[4] === "diff");
    if (!isFiles && !isGit) return false;
    if (method !== "GET") {
      sendJson(res, 405, { error: "These files are for looking at only" });
      return true;
    }
    const id = decodeParam(parts[2]!);
    if (!id) {
      sendJson(res, 400, { error: "Bad session id" });
      return true;
    }
    const resolved = resolveWorkspace(store, id);
    if ("error" in resolved) {
      sendJson(res, resolved.status, { error: resolved.error });
      return true;
    }
    if (parts[4] === "tree") sendJson(res, ...listTree(resolved.root, (url.searchParams.get("dir") ?? "").trim()));
    else if (parts[4] === "read") sendJson(res, ...readWorkspaceFile(resolved.root, (url.searchParams.get("path") ?? "").trim()));
    else if (parts[4] === "diff") sendJson(res, ...(await gitDiff(resolved.root, url.searchParams.get("path") ?? "")));
    else sendJson(res, ...(await gitStatus(resolved.root)));
    return true;
  };
}
