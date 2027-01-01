// The project's files by name, for "@" in the message box. In a git project git says what is ignored.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { GIT_ENV } from "./routes/workspace-diff.ts";
import { isSecretFolder } from "./secret-files.ts";

const run = promisify(execFile);
const SHOWN = 30;
const FRESH_MS = 5000;
const MOST = 200_000;
const WALK_MS = 3000;
const SKIP = new Set(["node_modules", "target", "dist", "venv"]);

/** In the order he is likely to want them: what is new or changed, then what lies higher up. */
type Listing = { files: string[]; lower: string[] };
const kept = new Map<string, { at: number; listing: Promise<Listing> }>();

const git = async (cwd: string, args: string[]) =>
  (await run("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", ...args], { cwd, env: GIT_ENV, timeout: 10_000, maxBuffer: 64 * 1024 * 1024 })).stdout;

/** What he ignores everywhere. His own settings name the file, or it is git's usual one. */
async function ignoredEverywhere(): Promise<string[]> {
  const usual = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "git", "ignore");
  const file = await run("git", ["config", "--global", "--type=path", "--get", "core.excludesFile"], { timeout: 5000 }).then((r) => r.stdout.trim(), () => usual);
  return fs.existsSync(file) ? ["--exclude-from=" + file] : [];
}

/** Null when git does not look after this folder. */
async function fromGit(root: string): Promise<{ all: string[]; changed: Set<string> } | null> {
  try {
    await git(root, ["rev-parse", "--is-inside-work-tree"]);
    // A folder that a repository around it ignores whole is not that repository's.
    if (await git(root, ["check-ignore", "-q", "."]).then(() => true, () => false)) return null;
  } catch {
    return null;
  }
  const also = await ignoredEverywhere();
  const list = async (...args: string[]) => (await git(root, ["ls-files", "-z", "--exclude-standard", ...also, ...args])).split("\0").filter((f) => f && !f.endsWith("/") && !f.split("/").includes("node_modules"));
  const [all, changed] = await Promise.all([list("--cached", "--others"), list("--modified", "--others")]);
  return { all, changed: new Set(changed) };
}

async function walked(root: string): Promise<string[]> {
  const found: string[] = [];
  const folders = [""];
  const until = Date.now() + WALK_MS;
  for (let i = 0; i < folders.length && found.length < MOST && Date.now() < until; i++) {
    const dir = folders[i]!;
    const entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      const rel = dir ? dir + "/" + e.name : e.name;
      if (e.isDirectory()) {
        if (!e.name.startsWith(".") && !SKIP.has(e.name) && !isSecretFolder(e.name)) folders.push(rel);
      } else found.push(rel);
    }
  }
  return found;
}

async function build(root: string): Promise<Listing> {
  const { all, changed } = (await fromGit(root)) ?? { all: await walked(root), changed: new Set<string>() };
  const order = all.slice(0, MOST).map((file) => ({ file, rank: changed.has(file) ? 0 : 1, depth: file.split("/").length }));
  order.sort((a, b) => a.rank - b.rank || a.depth - b.depth || a.file.length - b.file.length || (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
  const files = [...new Set(order.map((o) => o.file))];
  return { files, lower: files.map((f) => f.toLowerCase()) };
}

function listing(root: string): Promise<Listing> {
  const have = kept.get(root);
  if (have && Date.now() - have.at < FRESH_MS) return have.listing;
  const made = build(root);
  kept.delete(root);
  kept.set(root, { at: Date.now(), listing: made });
  if (kept.size > 4) kept.delete(kept.keys().next().value!);
  made.catch(() => kept.delete(root));
  return made;
}

const inOrder = (text: string, letters: string): boolean => {
  let at = -1;
  for (const c of letters) if ((at = text.indexOf(c, at + 1)) < 0) return false;
  return true;
};

/** 0 is best: the whole name, its start, inside it, inside the path, then letters in order. */
function score(file: string, q: string): number {
  const name = file.slice(file.lastIndexOf("/") + 1);
  if (name === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(q)) return 2;
  if (file.includes(q)) return 3;
  // With a "/" it is a piece of a path or nothing: a package name must not find files by stray letters.
  if (q.includes("/")) return -1;
  return inOrder(name, q) ? 4 : inOrder(file, q) ? 5 : -1;
}

/** The best matches that may be named. `shown` says no to secrets and to what is no longer a file. */
export async function fileNames(root: string, query: string, shown: (rel: string) => boolean): Promise<string[]> {
  const q = query.trim().toLowerCase();
  const { files, lower } = await listing(root);
  const ranks: string[][] = [[], [], [], [], [], []];
  if (!q) ranks[0] = files;
  else for (let i = 0; i < files.length; i++) {
    const s = score(lower[i]!, q);
    if (s >= 0) ranks[s]!.push(files[i]!);
  }
  const out: string[] = [];
  for (const rank of ranks) {
    for (const file of rank) {
      if (out.length >= SHOWN) return out;
      if (shown(file)) out.push(file);
    }
  }
  return out;
}
