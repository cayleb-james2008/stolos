// What the engine box sees of ~/.fx: his folder underneath, with everything written to it thrown away, so nothing
// a command creates or changes (mcp.json, AGENTS.md, skills, the login) reaches an fx outside the box. The folder
// cannot simply be read-only: to load a session fx has to set permissions on it.
import { lstatSync, mkdirSync, readdirSync, readlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inside } from "./box-git.ts";
import { canOverlay } from "./box-mounts.ts";

// Saved sessions and the files that belong to them: the real ones, writable.
const KEPT = ["sessions", "session-files"];
// Caches, saved MCP logins and per-process state: empty in the box, not even his to read.
const SCRATCH = ["mcp-tools", "usage-cache", "mcp-credentials", "backups", "terminal", "diagnostics"];
// Shared with the fx processes outside, so they have to be the real files.
const LOCKS = ["chatgpt-auth.lock", "settings.lock"];

export const fxHome = () => join(homedir(), ".fx");
export const fxLogin = () => join(fxHome(), "chatgpt-auth.json");

const stat = (path: string) => lstatSync(path, { throwIfNoEntry: false });

/** `extra` are the box's extra mounts; those under ~/.fx are made here. With `ownSessions` the box neither reads his
 *  saved sessions nor leaves its own among them. */
export function fxMounts(extra: { from: string; to: string }[], ownSessions = false): string[] {
  const fx = fxHome();
  mkdirSync(fx, { recursive: true, mode: 0o700 });
  for (const name of KEPT) mkdirSync(join(fx, name), { recursive: true, mode: 0o700 });
  for (const name of LOCKS) {
    try {
      writeFileSync(join(fx, name), "", { flag: "wx", mode: 0o600 });
    } catch {} // already there
  }
  // With something mounted inside it there is no overlay: an empty folder gets his entries one by one. A login
  // renewed outside then does not reach a running box, which is reopened for it.
  const whole = canOverlay(fx);
  const args = whole ? ["--overlay-src", fx, "--tmp-overlay", fx] : ["--tmpfs", fx];
  if (!whole) {
    for (const entry of readdirSync(fx, { withFileTypes: true })) {
      const path = join(fx, entry.name);
      if (KEPT.includes(entry.name) || SCRATCH.includes(entry.name)) continue;
      if (entry.isSymbolicLink()) args.push("--symlink", readlinkSync(path), path);
      else args.push("--ro-bind-try", path, path);
    }
  }
  // Real folders and files only: a link here would open whatever it points at.
  const locks = readdirSync(fx).filter((name) => name.endsWith(".lock") && stat(join(fx, name))?.isFile());
  for (const name of [...KEPT.filter((kept) => stat(join(fx, kept))?.isDirectory()), ...locks]) {
    if (!(ownSessions && KEPT.includes(name))) args.push("--bind", join(fx, name), join(fx, name));
  }
  if (ownSessions) for (const name of KEPT) args.push("--tmpfs", join(fx, name));
  for (const name of SCRATCH) args.push("--tmpfs", join(fx, name));
  // His settings stay as they are, unless the box was given its own.
  args.push("--ro-bind-try", join(fx, "settings.json"), join(fx, "settings.json"));
  for (const { from, to } of extra) if (inside(to, fx)) args.push("--ro-bind-try", from, to);
  return args;
}
