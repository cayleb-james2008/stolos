// The files laid over his folders and repositories so that the box sees something harmless instead.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { inside } from "./box-git.ts";

export const layerOf = (home: string, folder: string) => join(home, ".cache", "stolos", "cover", relative(home, folder));
export const isGitConfig = (path: string) => path.includes(`${sep}.git${sep}`);

const read = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

// A running box may be reading the old one, so it is replaced whole and only when it differs.
function replace(path: string, content: string): void {
  if (read(path) === content) return;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.${process.pid}`, content, { mode: 0o600 });
  renameSync(`${path}.${process.pid}`, path);
}

/** Only what git needs to read a repository: without it a sha256 or worktreeConfig one does not open. */
function essentials(config: string): string {
  let keep = false;
  return config
    .split("\n")
    .filter((line) => {
      if (line.trimStart().startsWith("[")) keep = /^\s*\[(core|extensions)\]/i.test(line);
      return keep;
    })
    .join("\n")
    .concat("\n");
}

const withoutLogins = (config: string) =>
  config
    .replace(/(https?:\/\/)[^\/\s"]*@/gi, "$1")
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\/\s":@]+):[^\/\s"]*@/gi, "$1@")
    .replace(/^\s*extraheader\s*=.*$/gim, "");

/** A copy of a config that holds a login, without it, or null when there is nothing to take out. */
export function redacted(path: string): string | null {
  const config = read(path);
  if (config === null) return null;
  const clean = withoutLogins(config);
  if (clean === config) return null;
  // Under .cache, which in the box is an empty folder of its own.
  const copy = join(homedir(), ".cache", "stolos", "redacted", createHash("sha1").update(path).digest("hex"));
  replace(copy, clean);
  return copy;
}

// An opaque folder shows nothing of what is under it, and costs no mount: there are thousands.
function blankFolders(layer: string, folder: string, secrets: string[]): void {
  const blanks: string[] = [];
  for (const path of secrets) {
    if (!inside(path, folder) || path === folder) continue;
    const blank = join(layer, relative(folder, path));
    try {
      mkdirSync(blank, { recursive: true });
      blanks.push(blank);
    } catch {} // inside something that is blank already
  }
  for (let at = 0; at < blanks.length; at += 500) {
    const batch = blanks.slice(at, at + 500);
    if (spawnSync("setfattr", ["-n", "user.overlay.opaque", "-v", "y", "--", ...batch]).status === 0) continue;
    // Without the mark the folder would show through. An empty file in its place hides it just as well.
    for (const blank of batch) {
      rmSync(blank, { recursive: true, force: true });
      writeFileSync(blank, "");
    }
  }
}

// Entries are only ever added, because a running box may be reading the tree.
export function cover(home: string, folder: string, secrets: Iterable<string>): void {
  const layer = layerOf(home, folder);
  mkdirSync(layer, { recursive: true });
  const all = [...secrets];
  blankFolders(layer, folder, all.filter((secret) => secret.endsWith(sep)).map((secret) => secret.slice(0, -1)));
  for (const secret of all) {
    if (secret.endsWith(sep)) continue;
    const paths = [secret];
    try {
      paths.push(realpathSync(secret)); // a link's target must not stay readable under its own name
    } catch {}
    for (const path of paths) {
      if (!inside(path, folder) || path === folder) continue;
      const blank = join(layer, relative(folder, path));
      try {
        if (isGitConfig(path)) replace(blank, essentials(read(path) ?? ""));
        else {
          mkdirSync(dirname(blank), { recursive: true });
          writeFileSync(blank, "", { flag: "wx" });
        }
      } catch {} // already there
    }
  }
}
