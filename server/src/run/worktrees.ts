// Isolated git worktrees for parallel Stolos runs and editing helpers (under ~/Work/scratch/worktrees, never /tmp).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WorktreeRec } from "../types.ts";

const GIT_ENV = (): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  HOME: os.homedir(),
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
});

const TIMEOUT_MS = 15_000;

export function worktreeRoot(): string {
  return process.env.STOLOS_WORKTREE_ROOT || path.join(os.homedir(), "Work", "scratch", "worktrees");
}

export function wtBinary(): string | null {
  const local = path.join(os.homedir(), ".local", "bin", "wt");
  if (fs.existsSync(local)) return local;
  for (const dir of (process.env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    const candidate = path.join(dir, "wt");
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function git(cwd: string, args: string[], preserveLeading = false): { ok: boolean; out: string; err: string } {
  try {
    const out = execFileSync("git", ["-c", "core.fsmonitor=false", ...args], {
      cwd,
      env: GIT_ENV(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: TIMEOUT_MS,
    });
    return { ok: true, out: preserveLeading ? out.trimEnd() : out.trim(), err: "" };
  } catch (e: any) {
    return { ok: false, out: String(e?.stdout ?? "").trim(), err: String(e?.stderr ?? e?.message ?? "").trim() };
  }
}

export type WorktreeProbe =
  | { ok: true; root: string; baseRef: string; head: string }
  | { ok: false; reason: string };

/** True only for a real git repo with at least one commit (unborn repos and plain folders stay on folder lock). */
export function canIsolateWorktree(folder: string): WorktreeProbe {
  if (process.env.STOLOS_NO_WORKTREES === "1") return { ok: false, reason: "disabled" };
  const top = git(folder, ["rev-parse", "--show-toplevel"]);
  if (!top.ok || !top.out) return { ok: false, reason: "not a git repository" };
  const head = git(top.out, ["rev-parse", "--verify", "HEAD"]);
  if (!head.ok || !head.out) return { ok: false, reason: "repository has no commits yet" };
  const sym = git(top.out, ["symbolic-ref", "--short", "HEAD"]);
  const baseRef = sym.ok && sym.out ? sym.out : head.out;
  return { ok: true, root: fs.realpathSync(top.out), baseRef, head: head.out };
}

const slug = (raw: string): string => raw.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "run";

/** Provision an isolated worktree under ~/Work/scratch/worktrees/<project>-<runId> (never /tmp). */
export function createWorktree(folder: string, runId: string, opts: { rootDir?: string; prefix?: string } = {}): WorktreeRec {
  const probe = canIsolateWorktree(folder);
  if (!probe.ok) throw new Error(`Cannot create worktree: ${probe.reason}`);
  const rootDir = path.resolve(opts.rootDir || worktreeRoot());
  fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 });
  const repoName = slug(path.basename(probe.root));
  const safeRun = slug(runId);
  const prefix = slug(opts.prefix || "stolos");
  const branch = `${prefix}/${safeRun}`;
  const dest = path.join(rootDir, `${repoName}-${safeRun}`);

  if (fs.existsSync(dest)) {
    const cur = git(dest, ["rev-parse", "--abbrev-ref", "HEAD"]);
    if (cur.ok && cur.out) return { path: dest, branch: cur.out, baseRef: probe.baseRef, createdAt: Date.now() };
    fs.rmSync(dest, { recursive: true, force: true });
  }

  // Try wt switch when available with an explicit worktree-path inside scratch; fall back to native git worktree.
  const wt = wtBinary();
  let created = false;
  if (wt && process.env.STOLOS_WT_NATIVE_ONLY !== "1") {
    try {
      execFileSync(
        wt,
        ["-C", probe.root, "-y", "--config-set", `worktree-path=${JSON.stringify(dest)}`, "switch", "--create", "--no-cd", branch],
        { cwd: probe.root, env: GIT_ENV(), stdio: "ignore", timeout: TIMEOUT_MS },
      );
      created = fs.existsSync(path.join(dest, ".git"));
    } catch {
      created = false;
    }
  }
  if (!created) {
    const branchExists = git(probe.root, ["show-ref", "--verify", "--quiet", `refs/heads/${branch}`]).ok;
    const args = branchExists ? ["worktree", "add", dest, branch] : ["worktree", "add", "-b", branch, dest, probe.head];
    const res = git(probe.root, args);
    if (!res.ok) throw new Error(`git worktree add failed: ${res.err || res.out}`);
  }
  return { path: fs.realpathSync(dest), branch, baseRef: probe.baseRef, createdAt: Date.now() };
}

export type WorktreeStatus = {
  exists: boolean;
  branch: string;
  baseRef: string;
  dirty: boolean;
  ahead: number;
  changedFiles: string[];
};

export function worktreeStatus(wt: WorktreeRec): WorktreeStatus {
  if (!fs.existsSync(wt.path)) {
    return { exists: false, branch: wt.branch, baseRef: wt.baseRef, dirty: false, ahead: 0, changedFiles: [] };
  }
  const st = git(wt.path, ["status", "--porcelain=v1"], true);
  const dirtyFiles = st.ok && st.out
    ? st.out.split("\n").filter((l) => l.length > 3).map((l) => l.slice(3).trim())
    : [];
  const rev = git(wt.path, ["rev-list", "--count", `${wt.baseRef}..HEAD`]);
  const ahead = rev.ok ? Number.parseInt(rev.out, 10) || 0 : 0;
  const committed = git(wt.path, ["diff", "--name-only", `${wt.baseRef}...HEAD`]);
  const committedFiles = committed.ok && committed.out ? committed.out.split("\n").filter(Boolean) : [];
  const changedFiles = [...new Set([...committedFiles, ...dirtyFiles])];
  return { exists: true, branch: wt.branch, baseRef: wt.baseRef, dirty: dirtyFiles.length > 0, ahead, changedFiles };
}

export type WorktreeDiff = { files: string[]; stat: string; patch: string };

export function worktreeDiff(wt: WorktreeRec, maxBytes = 64_000): WorktreeDiff {
  if (!fs.existsSync(wt.path)) return { files: [], stat: "", patch: "" };
  const status = worktreeStatus(wt);
  const stat = git(wt.path, ["diff", "--stat", wt.baseRef]);
  const patch = git(wt.path, ["diff", wt.baseRef]);
  return {
    files: status.changedFiles,
    stat: stat.ok ? stat.out : "",
    patch: (patch.ok ? patch.out : "").slice(0, maxBytes),
  };
}

export type MergeResult = { ok: boolean; merged: boolean; conflict?: boolean; commit?: string; message: string };

/** Safely merge a worktree's branch back into its base branch and remove the worktree on success. */
export function mergeWorktree(
  repoDir: string,
  wt: WorktreeRec,
  opts: { commitMessage?: string; cleanup?: boolean } = {},
): MergeResult {
  const probe = canIsolateWorktree(repoDir);
  if (!probe.ok) return { ok: false, merged: false, message: probe.reason };
  if (!fs.existsSync(wt.path)) return { ok: false, merged: false, message: "Worktree folder no longer exists." };

  const status = worktreeStatus(wt);
  if (status.dirty) {
    const add = git(wt.path, ["add", "-A"]);
    if (!add.ok) return { ok: false, merged: false, message: `Stage failed: ${add.err}` };
    const msg = opts.commitMessage || `Stolos worktree snapshot (${wt.branch})`;
    const commit = git(wt.path, ["-c", "user.name=Stolos", "-c", "user.email=stolos@local", "commit", "-m", msg]);
    if (!commit.ok) return { ok: false, merged: false, message: `Commit failed: ${commit.err || commit.out}` };
  }

  const after = worktreeStatus(wt);
  if (after.ahead === 0) {
    if (opts.cleanup !== false) removeWorktree(probe.root, wt, true);
    return { ok: true, merged: false, message: "No new commits to merge." };
  }

  const mainDirty = git(probe.root, ["status", "--porcelain=v1"]);
  if (mainDirty.ok && mainDirty.out) {
    return { ok: false, merged: false, message: `Base checkout at ${probe.root} has uncommitted changes; commit or stash them before merging ${wt.branch}.` };
  }

  const merge = git(probe.root, ["-c", "user.name=Stolos", "-c", "user.email=stolos@local", "merge", "--no-edit", wt.branch]);
  if (!merge.ok) {
    git(probe.root, ["merge", "--abort"]);
    return { ok: false, merged: false, conflict: true, message: `Merge conflict merging ${wt.branch} into ${wt.baseRef}: ${merge.err || merge.out}` };
  }
  const sha = git(probe.root, ["rev-parse", "--short", "HEAD"]).out;
  if (opts.cleanup !== false) removeWorktree(probe.root, wt, true);
  return { ok: true, merged: true, commit: sha, message: `Merged ${wt.branch} into ${wt.baseRef} (${sha}).` };
}

/** Remove an isolated worktree and its branch cleanly. */
export function removeWorktree(repoDir: string, wt: WorktreeRec, force = false): { ok: boolean; message: string } {
  const top = git(repoDir, ["rev-parse", "--show-toplevel"]);
  const root = top.ok && top.out ? top.out : repoDir;
  if (fs.existsSync(wt.path)) {
    const args = force ? ["worktree", "remove", "--force", wt.path] : ["worktree", "remove", wt.path];
    const rm = git(root, args);
    if (!rm.ok) {
      if (!force) return { ok: false, message: rm.err || rm.out || "Could not remove worktree." };
      fs.rmSync(wt.path, { recursive: true, force: true });
      git(root, ["worktree", "prune"]);
    }
  } else {
    git(root, ["worktree", "prune"]);
  }
  git(root, ["branch", force ? "-D" : "-d", wt.branch]);
  return { ok: true, message: `Removed worktree ${wt.branch}.` };
}
