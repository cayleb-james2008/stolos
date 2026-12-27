// What is visible inside the box, as bubblewrap mounts. Later mounts hide earlier ones.
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { acpMounts } from "./box-acp.ts";
import { claudeMounts } from "./box-claude.ts";
import { isGitConfig } from "./box-cover.ts";
import { fxHome, fxLogin, fxMounts } from "./box-fx.ts";
import { committedUnchanged, inside, redactions } from "./box-git.ts";
import { drain, folderMounts, newIndex, prepareHome, refresh, shownFolders, topFolders, type Index } from "./box-home.ts";
import type { Scratch } from "./box-scratch.ts";
import { canOverlay, mountsUnder } from "./box-mounts.ts";
import { gitConfigs, isSecretPath } from "./secret-files.ts";
import type { BoxSpec } from "./box.ts";

const TOOLS = [".local/bin", ".local/lib/node_modules", ".local/share/mise", ".agents", ".skill-library", ".cargo/bin", ".cargo/env", ".rustup", ".bun/bin", ".nuget", ".dotnet", ".gitconfig", ".config/git"];
// Writable, private, thrown away.
const CACHES = [".cache", ".npm", ".config", ".local/share", ".local/state", ".cargo", ".bun"];
const SKIP = new Set(["node_modules", ".git", "target", "dist", ".venv", "venv"]);
const PROJECT_BUDGET = 300;
// bwrap stops at 9000 arguments, three per hidden file.
const MAX_MASKS = 2500;

// ---- secret files in the project ----

const projects = new Map<string, Index>();
const projectIndex = (project: string) => newIndex(project, { skip: SKIP, file: (path) => isSecretPath(relative(project, path)) });

/** Drop what was learned about a folder that is gone for good. */
export const forgetProject = (project: string): void => void projects.delete(project);

function projectSecrets(project: string): string[] {
  let index = projects.get(project);
  if (!index) projects.set(project, (index = projectIndex(project)));
  return refresh(index, PROJECT_BUDGET);
}

export async function prepareBox(project: string, reads?: string[]): Promise<void> {
  if (!projects.has(project)) {
    const index = projectIndex(project);
    const end = Date.now() + PROJECT_BUDGET;
    while (index.pending.length && Date.now() < end) {
      drain(index, 10);
      await new Promise((done) => setImmediate(done));
    }
    projects.set(project, index);
  }
  await prepareHome(shownFolders(project, reads));
}

// A file that vanished must not be masked: bwrap would create an empty one on disk in its place.
function mask(files: string[]): string[] {
  const args: string[] = [];
  for (const file of files) {
    try {
      const target = lstatSync(file).isSymbolicLink() ? realpathSync(file) : file;
      if (statSync(target).isFile()) args.push("--ro-bind", "/dev/null", target);
    } catch {}
  }
  return args;
}

/** The mounts that cover what the project must not show: blank files and configs without logins. */
function covers(project: string): string[] {
  const listed = projectSecrets(project);
  const found = listed.filter((path) => !isGitConfig(path));
  const open = committedUnchanged(project, found);
  const secrets = found.filter((file) => !open.has(file));
  if (secrets.length > MAX_MASKS) {
    throw new Error(`This folder holds ${secrets.length} secret-looking files, more than the box can hide. Open a smaller folder: ${project}`);
  }
  // Submodules and repositories nested in the project included.
  const configs = [...gitConfigs(join(project, ".git")), ...listed.filter(isGitConfig)];
  return [...mask(secrets), ...redactions(project, configs)];
}

// A file replaced on the host drops the mount that covered it, so the file itself counts, not only its name.
const identity = (path: string) => {
  const at = statSync(path, { throwIfNoEntry: false });
  return `${path} ${at?.ino} ${at?.birthtimeMs}`;
};
const covered = (mounts: string[]) => mounts.filter((_, i) => i % 3 === 2).map(identity);

/**
 * Answers whether a box made with `mounts` is out of date: the project now has something to hide that it does not
 * cover, or the sign-in it reads (`login`) has been renewed outside.
 */
function staleCheck(project: string, mounts: string[], login: string | null): () => boolean {
  const hidden = new Set(covered(mounts));
  const signedIn = login && identity(login);
  return () => {
    try {
      if (login && identity(login) !== signedIn) return true;
      return covered(covers(project)).some((file) => !hidden.has(file));
    } catch {
      return true; // a new box says why
    }
  };
}

// ---- mounts ----

function system(): string[] {
  const args = ["--ro-bind", "/usr", "/usr", "--ro-bind", "/etc", "/etc", "--ro-bind-try", "/opt", "/opt"];
  for (const path of ["/bin", "/sbin", "/lib", "/lib64"]) {
    try {
      if (lstatSync(path).isSymbolicLink()) args.push("--symlink", readlinkSync(path), path);
      else args.push("--ro-bind", path, path);
    } catch {}
  }
  return args;
}

/** The project's files from before are checked on a throwaway copy, which some projects cannot have. */
export class NoThrowaway extends Error {}

function home(shown: string[], reach: string[], scratch: Scratch | null): { args: string[]; seal: string[] } {
  const root = homedir();
  const layered = (mounts: string[]) => scratch?.writable(mounts) ?? mounts;
  // With a scratch layer the whole home is writable already, and all of it counts against one limit.
  const args = scratch ? ["--bind", scratch.home, root] : ["--tmpfs", root];
  for (const name of CACHES) args.push(scratch ? "--dir" : "--tmpfs", join(root, name));
  // Crates already downloaded stay usable; new ones are thrown away with the box.
  for (const name of [".cargo/registry", ".cargo/git"]) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    args.push(...(canOverlay(path) ? layered(["--overlay-src", path, "--tmp-overlay", path]) : ["--ro-bind", path, path]));
  }
  const mountOf = folderMounts(shown, reach);
  // Key folders covered one by one are empty tmpfs mounts, to be made read-only once everything is in place.
  const seal: string[] = [];
  const show = (folder: string) => {
    for (const piece of mountOf(folder) ?? []) {
      args.push(...layered(piece));
      if (piece[0] === "--tmpfs") seal.push("--remount-ro", piece[1]!);
    }
  };
  shown.forEach(show);
  for (const link of topFolders(root).links) args.push("--symlink", readlinkSync(link), link);
  const agents = join(root, ".agents");
  for (const name of TOOLS) {
    const path = join(root, name);
    if (!existsSync(path)) continue;
    if (path === agents) show(agents);
    else args.push(...layered(["--ro-bind-try", path, path]));
  }
  // Python packages installed for the user: only the interpreter folders, not other libraries in ~/.local/lib.
  const pyLib = join(root, ".local/lib");
  try {
    for (const entry of readdirSync(pyLib, { withFileTypes: true })) {
      if (!entry.isDirectory() || !entry.name.startsWith("python")) continue;
      const path = join(pyLib, entry.name);
      args.push(...layered(["--ro-bind-try", path, path]));
    }
  } catch {}
  const gitSecrets = join(root, ".config/git/credentials");
  args.push(...mask([gitSecrets]));
  // NuGet.Config can hold feed passwords.
  if (existsSync(join(root, ".nuget/NuGet"))) args.push("--tmpfs", join(root, ".nuget/NuGet"));
  return { args, seal };
}

export function viewArgs(spec: BoxSpec, network: string[], git: string[], scratch: Scratch | null): { args: string[]; isStale: () => boolean } {
  const { project, tmp } = spec;
  const mode = spec.projectMode ?? "write";
  const root = homedir();
  if (inside(root, project)) throw new Error(`The project cannot be your home folder or one above it: ${project}`);
  const shown = shownFolders(project, spec.reads);
  // A worktree's git folder is mounted too.
  const reach = [project, ...git.filter((arg) => arg.startsWith("/") && !inside(arg, project))];
  // Unsized, a tmpfs may take half the memory.
  const limit = scratch ? ["--size", String(2 ** 30)] : [];
  const args = [...system(), "--proc", "/proc", "--dev", "/dev", ...limit, "--tmpfs", "/run", "--bind", tmp, "/tmp", ...network];
  const mine = home(shown, reach, scratch);
  args.push(...mine.args);
  if (scratch) args.push(...limit, "--tmpfs", "/dev/shm", "--bind", scratch.varTmp, "/var/tmp");
  const extra = spec.extraReadOnly ?? [];
  if (spec.engine) args.push(...fxMounts(extra, spec.ownSessions));
  if (spec.claude) args.push(...claudeMounts(spec.claude));
  if (spec.acp) args.push(...acpMounts(spec.acp));
  const thrown = ["--overlay-src", project, "--tmp-overlay", project];
  if (mode === "throwaway") {
    if (!canOverlay(project)) {
      const why = mountsUnder(project)[0];
      throw new NoThrowaway(
        `The files from before this change could not be checked: ${why ? `${why} is mounted inside the project` : "its disk does not allow it"}, and a throwaway copy cannot be made of it.`,
      );
    }
    args.push(...(scratch?.writable(thrown) ?? thrown));
  } else args.push("--bind", project, project);
  const hidden = covers(project);
  args.push(...git, ...hidden);
  for (const { from, to } of extra) {
    if (spec.engine && inside(to, fxHome())) continue;
    if (existsSync(from)) args.push("--ro-bind-try", from, to);
  }
  if (spec.control) {
    // The control socket opens ports on the host, so the box must never reach it.
    const control = resolve(spec.control);
    if (inside(control, project) || inside(control, tmp)) throw new Error("The box control socket must be outside the project and its tmp folder");
    const visible = shown.some((folder) => inside(control, folder));
    // pasta has made the socket by the time bwrap runs.
    if (visible) args.push("--ro-bind", "/dev/null", control);
  }
  for (const folder of spec.hide ?? []) {
    // Never the project's own folder or one it is in.
    if (!existsSync(folder) || inside(project, folder)) continue;
    args.push("--tmpfs", folder);
    mine.seal.push("--remount-ro", folder);
  }
  // Without this, writes to the empty home and root would quietly succeed and vanish.
  args.push(...mine.seal);
  if (!scratch) args.push("--remount-ro", root);
  args.push("--remount-ro", "/");
  const readsLogin = spec.engine && !extra.some((mount) => mount.to === fxLogin());
  return { args, isStale: staleCheck(project, hidden, readsLogin ? fxLogin() : null) };
}
