// The plain git calls behind Snapshots. Every call runs on Stolos's own shadow repository with a clean
// environment, so the owner's repository is only ever read and their git settings never apply.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export type Repo = { shadow: string; root: string; exclude: string; projectIndex: string | null; own: string | null; flags: string[] };
export type Entry = { path: string; status: string; oldMode: string; newMode: string; oldOid: string; newOid: string };

const BASE_ENV: NodeJS.ProcessEnv = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_ATTR_NOSYSTEM: "1",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_LITERAL_PATHSPECS: "1",
  LC_ALL: "C",
};

const CONFIG = [
  "core.hooksPath=/dev/null", "core.fsmonitor=false", "core.autocrlf=false", "core.safecrlf=false",
  "core.attributesFile=/dev/null", "core.filemode=true", "core.symlinks=true", "core.trustctime=true",
  "core.ignorecase=false", "core.compression=1", "core.fsync=none", "core.quotePath=false", "gc.auto=0",
  // Four times as fast, and pictures would not get smaller anyway. The rare repack does compress.
  "core.looseCompression=0",
];

/** Without these, git would convert line endings or run filters that the project's attributes ask for. */
const ATTRIBUTES = "* -text -ident -filter !eol !working-tree-encoding !diff\n";
/** Lowest priority: a project's own ignore file can bring any of these back. */
const DEFAULT_EXCLUDES = "node_modules/\n.venv/\n__pycache__/\n";

export type GitOptions = { workTree?: string; index?: string; input?: string; timeout?: number; signal?: AbortSignal };

/** A folder with more files than a snapshot can follow, or a listing that took too long for the same reason. */
export class TooMany extends Error {
  constructor() {
    super("there are too many of them. Open a folder inside it instead");
  }
}

export function git(repo: Repo, args: string[], options: GitOptions = {}): Promise<{ out: Buffer; err: string }> {
  const env: NodeJS.ProcessEnv = { ...BASE_ENV, GIT_DIR: repo.shadow };
  if (options.workTree) env.GIT_WORK_TREE = options.workTree;
  if (options.index) env.GIT_INDEX_FILE = options.index;
  const config = [...CONFIG, "core.excludesFile=" + repo.exclude, "core.bare=" + !options.workTree];
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      [...config.flatMap((c) => ["-c", c]), ...args],
      { env, cwd: options.workTree ?? repo.shadow, encoding: "buffer", maxBuffer: 512 * 1024 * 1024, timeout: options.timeout, signal: options.signal },
      (error, out, err) => {
        const text = err.toString("utf8");
        if (options.timeout && error?.killed) reject(new TooMany());
        else if (error) reject(new Error("git " + args[0] + " failed: " + (text.trim() || error.message)));
        else resolve({ out, err: text });
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.input ?? "");
  });
}

export async function updateIndex(repo: Repo, flags: string[], records: string[], input = "--stdin"): Promise<void> {
  if (!records.length) return;
  const options = { workTree: repo.root, index: path.join(repo.shadow, "index"), input: records.map((r) => r + "\0").join("") };
  await git(repo, ["update-index", ...flags, "-z", input], options);
}

export function nulList(out: Buffer): string[] {
  const parts = out.toString("utf8").split("\0");
  parts.pop();
  return parts;
}

/** Find the project's git folder by reading files only, so none of its configured programs can run. */
function projectGit(root: string): { common: string; index: string } | null {
  const dotGit = path.join(root, ".git");
  try {
    let dir = dotGit;
    if (fs.statSync(dotGit).isFile()) {
      const target = /^gitdir: (.+)$/m.exec(fs.readFileSync(dotGit, "utf8"))?.[1];
      if (!target) return null;
      dir = path.resolve(root, target);
    }
    let common = dir;
    try {
      common = path.resolve(dir, fs.readFileSync(path.join(dir, "commondir"), "utf8").trim());
    } catch {
      // not a worktree
    }
    return { common, index: path.join(dir, "index") };
  } catch {
    return null;
  }
}

/** His private ignore list for the project, also when it is a worktree. */
export function excludeFile(root: string): string | null {
  const found = projectGit(root);
  const file = found && path.join(found.common, "info", "exclude");
  return file && fs.statSync(file, { throwIfNoEntry: false })?.isFile() ? file : null;
}

export async function openRepo(shadow: string, root: string, dataDir: string): Promise<Repo> {
  const found = projectGit(root);
  const inside = path.relative(root, dataDir);
  // Stolos's own data must not snapshot itself when it lives inside the project.
  const own = inside && inside !== ".." && !inside.startsWith("../") && !path.isAbsolute(inside) ? inside + "/" : null;
  const repo: Repo = {
    shadow,
    root,
    exclude: excludeFile(root) ?? "/dev/null",
    projectIndex: found && fs.existsSync(found.index) ? found.index : null,
    own,
    flags: own ? ["--exclude=/" + own] : [],
  };
  if (!fs.existsSync(path.join(shadow, "info", "attributes"))) {
    fs.mkdirSync(shadow, { recursive: true, mode: 0o700 });
    await git(repo, ["init", "-q", "--bare", "--template="]);
    fs.mkdirSync(path.join(shadow, "info"), { recursive: true });
    fs.writeFileSync(path.join(shadow, "info", "exclude"), DEFAULT_EXCLUDES);
    fs.writeFileSync(path.join(shadow, "info", "attributes"), ATTRIBUTES);
  }
  return repo;
}

/** What differs between two trees, one entry per file. */
export async function entries(repo: Repo, from: string, to: string): Promise<Entry[]> {
  for (const tree of [from, to]) checkTree(tree);
  if (from === to) return [];
  const { out } = await git(repo, ["diff-tree", "-r", "-z", "--no-renames", "--no-abbrev", from, to]);
  const parts = nulList(out);
  const found: Entry[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const [oldMode, newMode, oldOid, newOid, status] = parts[i]!.slice(1).split(" ") as [string, string, string, string, string];
    found.push({ path: parts[i + 1]!, status, oldMode, newMode, oldOid, newOid });
  }
  return found;
}

export function checkTree(tree: string): void {
  if (!/^[0-9a-f]{40}$/.test(tree)) throw new Error("not a snapshot id: " + tree);
}
