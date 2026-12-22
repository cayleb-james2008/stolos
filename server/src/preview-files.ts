// Which file of a project a preview address means, opened so that nothing outside the project can be read.
import fs from "node:fs";
import path from "node:path";
import { isSecretPath } from "./secret-files.ts";
import { isSecretWorkspacePath, resolveWithin } from "./util.ts";

export type OpenFile = { fd: number; size: number };

/**
 * Opens an already resolved path. A link put in its place since (on the file or on a folder above it) is refused:
 * the kernel's own name for what was opened has to be the path that was checked.
 */
export function openInside(real: string): OpenFile | null {
  let fd: number;
  try {
    // Without O_NONBLOCK, opening a pipe waits for a writer and stops the whole daemon.
    fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    const st = fs.fstatSync(fd);
    if (st.isFile() && fs.readlinkSync("/proc/self/fd/" + fd) === real) return { fd, size: st.size };
  } catch {
    // Unknown is refused.
  }
  fs.closeSync(fd);
  return null;
}

/** The resolved path of `relative`, unless it leaves the project or is hidden or secret, as asked or as resolved. */
function allowed(root: string, relative: string): string | null {
  const real = resolveWithin(root, relative || ".");
  if (!real) return null;
  for (const name of [relative, path.relative(root, real)]) {
    if (!name) continue;
    if (name.split("/").some((part) => part.startsWith("."))) return null;
    if (isSecretPath(name) || isSecretWorkspacePath(root, path.join(root, name))) return null;
  }
  return real;
}

/**
 * The file for the decoded parts of an address; a last part of "" asks for a folder's index.html.
 * "folder" means a folder was asked for without its closing slash.
 */
export function findFile(project: string, parts: string[]): (OpenFile & { name: string }) | "folder" | null {
  const slash = parts.at(-1) === "";
  const names = slash ? parts.slice(0, -1) : parts;
  // An encoded slash or an empty part would turn a relative name into an absolute one.
  if (names.some((part) => !part || part.includes("/") || part.includes("\0") || part.startsWith("."))) return null;
  try {
    const root = fs.realpathSync(project);
    let real = allowed(root, names.join("/"));
    if (!real) return null;
    if (fs.statSync(real).isDirectory()) {
      if (!slash && names.length) return "folder";
      real = allowed(root, [...names, "index.html"].join("/"));
    } else if (slash) return null;
    const open = real ? openInside(real) : null;
    return open && { ...open, name: real! };
  } catch {
    return null;
  }
}
