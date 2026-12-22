// Git and the box: nothing written there may run later on the host (hooks, config, a redirected git folder),
// and only committed files are exempt from hiding.
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, watch, writeFileSync, type FSWatcher } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { redacted } from "./box-cover.ts";
import { canOverlay } from "./box-mounts.ts";
import { committed } from "./secret-files.ts";

export const inside = (path: string, root: string) => path === root || path.startsWith(root.endsWith(sep) ? root : root + sep);

const read = (path: string) => {
  try {
    return readFileSync(path, "utf8").trim();
  } catch {
    return null;
  }
};

const folders = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(dir, entry.name));
  } catch {
    return [];
  }
};

const submodules = (common: string): string[] => {
  const find = (dir: string, depth: number): string[] =>
    folders(dir).flatMap((child) => (existsSync(join(child, "HEAD")) ? [child] : depth < 3 ? find(child, depth + 1) : []));
  return find(join(common, "modules"), 0);
};

const usesWorktreeConfig = (dir: string) => /worktreeconfig\s*=\s*true/i.test(read(join(dir, "config")) ?? "");
const ensure = (path: string) => {
  if (!existsSync(path)) writeFileSync(path, "");
};

// The git folder a `.git` file points to, only when that folder points back: the file sits in the project.
function linkedGitDir(project: string): { dir: string; common: string } | null {
  const target = /^gitdir: (.+)$/m.exec(read(join(project, ".git")) ?? "")?.[1];
  if (!target) return null;
  const dir = resolve(project, target);
  if (!existsSync(join(dir, "HEAD"))) return null;
  const common = resolve(dir, read(join(dir, "commondir")) ?? ".");
  const back = read(join(dir, "gitdir"));
  if (back && resolve(dir, back) === join(project, ".git") && dirname(dir) === join(common, "worktrees")) return { dir, common };
  const worktree = /^\s*worktree\s*=\s*(.+)$/m.exec(read(join(dir, "config")) ?? "")?.[1];
  return worktree && resolve(dir, worktree) === project ? { dir, common: dir } : null;
}

export function gitMounts(project: string, mode: "write" | "throwaway", scratch = false): string[] {
  const dotGit = join(project, ".git");
  let isFile: boolean;
  try {
    isFile = !lstatSync(dotGit).isDirectory();
  } catch {
    return [];
  }
  const linked = isFile ? linkedGitDir(project) : null;
  if (isFile && !linked) return existsSync(dotGit) ? ["--ro-bind", dotGit, dotGit] : [];
  const common = linked?.common ?? dotGit;
  // Writable and thrown away; read-only where something mounted inside rules that out.
  const thrown = (path: string) => (canOverlay(path) ? ["--overlay-src", path, "--tmp-overlay", path] : ["--ro-bind", path, path]);
  // A scratch box leaves nothing behind outside the project, a worktree's shared git folder included.
  if (scratch && mode === "write" && !inside(common, project)) {
    return [...thrown(common), "--ro-bind", dotGit, dotGit];
  }
  if (mode !== "write") {
    // Inside the project the project's own mount already covers it.
    if (inside(common, project)) return [];
    return thrown(common);
  }

  const args: string[] = [];
  // A mount point cannot be renamed or removed, so these can't be swapped for a copy with hooks in it.
  const pin = (path: string) => existsSync(path) && args.push("--bind", path, path);
  const lock = (path: string) => {
    // -try: another box's guard may remove an unwanted file between this look and the start.
    if (existsSync(path)) args.push("--ro-bind-try", realpathSync(path), realpathSync(path));
  };
  const guard = (dir: string) => {
    // bwrap needs something to mount on; an empty hooks folder or config changes nothing for git.
    if (!existsSync(join(dir, "hooks"))) mkdirSync(join(dir, "hooks"));
    if (!existsSync(join(dir, "config"))) writeFileSync(join(dir, "config"), "");
    lock(join(dir, "hooks"));
    lock(join(dir, "config"));
    if (usesWorktreeConfig(dir)) ensure(join(dir, "config.worktree"));
    lock(join(dir, "config.worktree"));
  };
  pin(common);
  guard(common);
  lock(join(common, "commondir"));

  pin(join(common, "worktrees"));
  for (const worktree of folders(join(common, "worktrees"))) {
    pin(worktree);
    if (usesWorktreeConfig(common)) ensure(join(worktree, "config.worktree"));
    for (const name of ["commondir", "gitdir", "config.worktree"]) lock(join(worktree, name));
  }
  pin(join(common, "modules"));
  for (const module of submodules(common)) {
    pin(module);
    guard(module);
  }
  if (isFile) lock(dotGit);

  // Hooks the repo keeps in the project itself (core.hooksPath, as husky does).
  const hooks = /^\s*hookspath\s*=\s*(.+)$/im.exec(read(join(common, "config")) ?? "")?.[1];
  const path = hooks && resolve(project, hooks.replace(/^"|"$/g, ""));
  if (path && path !== project && inside(path, project)) {
    mkdirSync(path, { recursive: true });
    for (let dir = dirname(path); dir !== project; dir = dirname(dir)) args.unshift("--bind", dir, dir);
    lock(path);
  }
  return args;
}

// ---- files git would obey that did not exist when the box started ----
// They cannot be locked in advance without creating them, and a `commondir` file that merely
// exists makes other tools (gitoxide, so starship) read the repository as a linked worktree.

type Watched = { users: number; names: string[]; had: Set<string>; config: string; watcher: FSWatcher | null; again?: NodeJS.Timeout };
const watched = new Map<string, Watched>();

const present = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

/** Removes what was planted. True when something is still there. */
function sweep(dir: string, state: Watched): boolean {
  let left = false;
  for (const name of state.names) {
    const path = join(dir, name);
    if (state.had.has(name) || !present(path)) continue;
    if (name === "config.worktree" && usesWorktreeConfig(state.config)) continue;
    try {
      rmSync(path, { recursive: true, force: true });
    } catch {}
    left ||= present(path);
  }
  return left;
}

/** Looks again until it is gone: a folder that is being filled fails to go, and no event tells when it could. */
function keepClear(dir: string, state: Watched): void {
  if (watched.get(dir) !== state) return;
  clearTimeout(state.again);
  if (sweep(dir, state) || !state.watcher) state.again = setTimeout(() => keepClear(dir, state), state.watcher ? 50 : 500).unref();
}

process.on("exit", () => {
  for (const [dir, state] of watched) sweep(dir, state);
});

// Boxes on one project share the first one's picture, so a file planted by one is never "old" to another.
function hold(dir: string, names: string[], config: string): () => void {
  let state = watched.get(dir);
  if (!state) {
    const made: Watched = { users: 0, names, had: new Set(names.filter((name) => present(join(dir, name)))), config, watcher: null };
    watched.set(dir, made);
    try {
      made.watcher = watch(dir, { persistent: false }, () => keepClear(dir, made)).on("error", () => {
        made.watcher = null;
        keepClear(dir, made);
      });
    } catch {
      keepClear(dir, made); // no watcher to be had: look now and then
    }
    state = made;
  }
  const held = state;
  held.users++;
  return () => {
    sweep(dir, held);
    if (--held.users > 0) return;
    clearTimeout(held.again);
    held.watcher?.close();
    watched.delete(dir);
  };
}

/** Call before a box writes to `project`; call the result once the box has ended. */
export function guardGit(project: string): () => void {
  const linked = linkedGitDir(project);
  const dotGit = join(project, ".git");
  const common = linked?.common ?? dotGit;
  if (!linked && !existsSync(join(dotGit, "HEAD"))) return () => {};
  const releases = [
    ...[common, ...submodules(common)].map((dir) => hold(dir, ["commondir", "config.worktree"], dir)),
    ...folders(join(common, "worktrees")).map((dir) => hold(dir, ["config.worktree"], common)),
  ];
  let released = false;
  return () => {
    if (released) return;
    released = true;
    for (const release of releases) release();
  };
}

// ---- remote addresses stay, logins do not ----

/** Mounts a copy without the login over each config of the project that holds one. */
export function redactions(project: string, configs: string[]): string[] {
  const linked = linkedGitDir(project);
  const common = linked?.common ?? join(project, ".git");
  const all = [...configs, join(common, "config"), join(common, "config.worktree"), ...(linked ? [join(linked.dir, "config.worktree")] : [])];
  const args: string[] = [];
  for (const config of new Set(all)) {
    // A file that is gone must not be mounted on: bwrap would create it in the project.
    if (!existsSync(config)) continue;
    const path = realpathSync(config);
    const copy = redacted(path);
    if (copy) args.push("--ro-bind", copy, path);
  }
  return args;
}

// ---- committed files in the project stay readable ----

const stamp = (path: string) => {
  try {
    const at = statSync(path);
    return `${at.mtimeMs}:${at.ctimeMs}:${at.size}:${at.ino}`;
  } catch {
    return "-";
  }
};

function indexFile(project: string): string | null {
  for (let dir = project; ; dir = dirname(dir)) {
    const dotGit = join(dir, ".git");
    if (existsSync(dotGit)) {
      const target = /^gitdir: (.+)$/m.exec(read(dotGit) ?? "")?.[1];
      return join(target ? resolve(dir, target) : dotGit, "index");
    }
    if (dir === dirname(dir)) return null;
  }
}

const answers = new Map<string, { key: string; open: Set<string> }>();

/**
 * Of `files`, those the project's git tracks and whose content is what the index holds. Being listed in the
 * index is not enough: the box can write the index, but not an entry matching a file it cannot read.
 */
export function committedUnchanged(project: string, files: string[]): Set<string> {
  const index = files.length ? indexFile(project) : null;
  if (!index) return new Set();
  const key = [index, ...files].map((path) => `${path} ${stamp(path)}`).join("\n");
  const known = answers.get(project);
  if (known?.key === key) return known.open;
  const open = new Set<string>();
  const tracked = [...committed(project, files)].filter((file) => !lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink());
  // No filters, hooks or monitors: the repository may be one the box made.
  const git = (args: string[]) =>
    execFileSync("git", ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--literal-pathspecs", ...args], {
      cwd: project,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0" },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      maxBuffer: 64 * 1024 * 1024,
    });
  try {
    for (let at = 0; at < tracked.length; at += 500) {
      const batch = tracked.slice(at, at + 500);
      const names = batch.map((file) => relative(project, file));
      const staged = new Map<string, string>();
      for (const line of git(["ls-files", "-s", "-z", "--", ...names]).split("\0")) {
        const entry = /^\d+ ([0-9a-f]+) 0\t([\s\S]*)$/.exec(line);
        if (entry) staged.set(entry[2]!, entry[1]!);
      }
      const disk = git(["hash-object", "--no-filters", "--", ...names]).split("\n");
      batch.forEach((file, i) => staged.get(names[i]!) === disk[i] && open.add(file));
    }
  } catch {
    open.clear(); // unsure means hidden
  }
  answers.set(project, { key, open });
  return open;
}
