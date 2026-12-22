// A copy of a project as it was in one snapshot, for a practice run. The project itself is only read.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { isSecretPath } from "../secret-files.ts";
import { excludeFile } from "../snapshots-git.ts";
import type { Snapshots } from "../snapshots.ts";
import { ensurePrivateDir } from "../util.ts";

export const LIMITS = { bytes: 2 * 1024 ** 3, files: 200_000 };
export type Limits = typeof LIMITS;

export class TooBig extends Error {}

const exec = promisify(execFile);

/** A new history that begins with these files. The real one is not copied: it may already hold the
 *  corrected work, secrets once committed, and logins in its settings. */
async function freshGit(source: string, dest: string, signal: AbortSignal): Promise<void> {
  if (!fs.existsSync(path.join(source, ".git"))) return;
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", LC_ALL: "C" };
  const git = (...args: string[]) => exec("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false", "-c", "user.name=Stolos", "-c", "user.email=stolos@localhost", ...args], { cwd: dest, env, signal, maxBuffer: 64 * 1024 * 1024 });
  await git("init", "-q");
  const exclude = excludeFile(source);
  if (exclude) {
    fs.mkdirSync(path.join(dest, ".git", "info"), { recursive: true });
    fs.copyFileSync(exclude, path.join(dest, ".git", "info", "exclude"));
  }
  await git("add", "-A");
  await git("commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "Before practice");
}

/** `dest` must not exist yet. Secret files, git folders, sockets and devices are never copied. */
export async function stage(opts: { source: string; tree: string; dest: string; snapshots: Snapshots; signal: AbortSignal; limits?: Limits }): Promise<void> {
  const { source, tree, dest, snapshots, signal } = opts;
  const limits = opts.limits ?? LIMITS;
  const root = fs.realpathSync(source);
  const now = (await snapshots.take(root)).tree;
  let files = 0;
  let bytes = 0;
  ensurePrivateDir(path.dirname(dest));
  await fs.promises.cp(root, dest, {
    recursive: true,
    mode: fs.constants.COPYFILE_FICLONE,
    verbatimSymlinks: true,
    filter: async (from) => {
      signal.throwIfAborted();
      if (from === root) return true;
      if (path.basename(from) === ".git" || isSecretPath(path.relative(root, from))) return false;
      const stat = await fs.promises.lstat(from);
      if (stat.isDirectory() || stat.isSymbolicLink()) return true;
      if (!stat.isFile()) return false;
      files++;
      bytes += stat.size;
      if (files > limits.files || bytes > limits.bytes) throw new TooBig("The project is too big to practise on.");
      return true;
    },
  });
  signal.throwIfAborted();
  await snapshots.applyTo(dest, root, now, tree, (file) => !isSecretPath(file));
  await freshGit(root, dest, signal);
}
