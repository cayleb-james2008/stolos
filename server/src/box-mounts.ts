// A folder with something mounted inside it (a network drive, an external disk, a docker volume) cannot be the
// lower side of an overlay: the kernel will not let a box look underneath a mount. It is shown with a plain bind
// and covered around the mounts instead.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { inside } from "./box-git.ts";

/** What is mounted below this folder, the folder itself not counted. */
export function mountsUnder(folder: string): string[] {
  let table = "";
  try {
    table = readFileSync("/proc/self/mountinfo", "utf8");
  } catch {}
  return table
    .split("\n")
    .map((line) => (line.split(" ")[4] ?? "").replace(/\\([0-7]{3})/g, (_, octal: string) => String.fromCharCode(parseInt(octal, 8))))
    .filter((point) => point !== folder && inside(point, folder));
}

// Whether a filesystem can lie under an overlay, asked once for each.
const filesystems = new Map<number, boolean>();

export function canOverlay(folder: string, mounts = mountsUnder(folder)): boolean {
  if (mounts.some((point) => point !== folder && inside(point, folder))) return false;
  const device = statSync(folder, { throwIfNoEntry: false })?.dev;
  if (device === undefined) return false;
  let known = filesystems.get(device);
  if (known === undefined) {
    const probe = ["--unshare-user", "--ro-bind", "/", "/", "--overlay-src", folder, "--tmp-overlay", folder, "true"];
    filesystems.set(device, (known = spawnSync("bwrap", probe, { timeout: 5000, stdio: "ignore" }).status === 0));
  }
  return known;
}

// A box with this many covers of single files starts about 20 ms later; with 1000, 60 ms.
export const COVER_LIMIT = 600;

const real = (path: string) => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};

/**
 * The mounts that show `folder` with everything in `covered` hidden (a key folder ends in a slash). Subfolders
 * with nothing mounted below them get an overlay as usual; only along the way to a mount is each thing covered by
 * itself. `skip` are folders that get mounts of their own later. Null when that takes more than `left.covers`.
 */
export function coverAround(folder: string, layer: string, covered: Set<string>, skip: string[], left: { covers: number }): string[][] | null {
  const mounts = mountsUnder(folder);
  const pieces: string[][] = [["--ro-bind", folder, folder]];
  const add = (...piece: string[]) => (pieces.push(piece), pieces.length - 1 <= left.covers);
  const walk = (dir: string, below: string[]): boolean => {
    const onTheWay = mounts.some((point) => point !== dir && inside(point, dir));
    if (!onTheWay && !below.length) return true;
    if (!onTheWay && existsSync(dir) && canOverlay(dir, mounts)) {
      return add("--overlay-src", dir, "--overlay-src", join(layer, relative(folder, dir)), "--ro-overlay", dir);
    }
    const children = new Map<string, string[]>();
    for (const path of [...below, ...mounts.filter((point) => point !== dir && inside(point, dir))]) {
      const name = relative(dir, path).split(sep)[0]!;
      const child = join(dir, name);
      const list = children.get(child) ?? [];
      children.set(child, list);
      if (below.includes(path) && path !== child && path !== child + sep) list.push(path);
    }
    for (const [child, rest] of children) {
      if (skip.some((own) => inside(child, own))) continue;
      const keys = covered.has(child + sep);
      if (!keys && !covered.has(child)) {
        if (!walk(child, rest)) return false;
        continue;
      }
      // A link is covered where it leads; one that leads out of here is covered with the folder it leads into.
      const target = real(child);
      if (!target || !inside(target, folder)) continue;
      if (statSync(target).isDirectory()) {
        if (!add("--tmpfs", target)) return false;
      } else {
        // A git config is replaced by its reduced copy, which is in the layer.
        const copy = join(layer, relative(folder, child));
        const blank = child.includes(`${sep}.git${sep}`) && existsSync(copy) ? copy : "/dev/null";
        if (!add("--ro-bind", blank, target)) return false;
      }
    }
    return true;
  };
  if (!walk(folder, [...covered].filter((path) => path !== folder + sep && inside(path, folder)))) return null;
  left.covers -= pieces.length - 1;
  return pieces;
}
