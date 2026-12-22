// For a check box: writes outside the project succeed and are thrown away, as if it ran on his computer and was
// undone. They all go into one size-limited tmpfs, made in pasta's own mount space, so the host never sees it.
import { spawnSync } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import { relative } from "node:path";
import { inside } from "./box-git.ts";
import { canOverlay } from "./box-mounts.ts";

const SIZE = "size=2g,nr_inodes=1m,mode=0700";

// Args: the folder to mount on, how many overlays, files of his home to copy, "--", then the command.
const SCRIPT = `set -e
mount -t tmpfs -o ${SIZE} none "$1"
layer=$1; count=$2; shift 2
list=; i=0; while [ "$i" -lt "$count" ]; do list="$list $layer/u$i $layer/w$i"; i=$((i+1)); done
mkdir "$layer/home" "$layer/vartmp" $list
files=; while [ "$1" != -- ]; do files="$files $1"; shift; done; shift
if [ -n "$files" ]; then (cd "$HOME" && cp -L --parents -- $files "$layer/home"); fi
exec "$@"`;

let works: boolean | undefined;

/** Whether this computer lets a box have a scratch layer at all. Nested boxes often do not. */
export function canScratch(dir: string): boolean {
  works ??=
    spawnSync(
      "pasta",
      ["--config-net", "-q", "-t", "none", "-u", "none", "-T", "none", "-U", "none", "--", "/bin/sh", "-c", SCRIPT, "sh", dir, "1", "--",
        "bwrap", "--unshare-user", "--ro-bind", "/", "/", "--overlay-src", "/usr/share", "--overlay", `${dir}/u0`, `${dir}/w0`, "/usr/share", "true"],
      { timeout: 5000, stdio: "ignore" },
    ).status === 0;
  return works;
}

/** The writable layer of one box. */
export class Scratch {
  private count = 0;
  private copies: string[] = [];
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  get home(): string {
    return `${this.dir}/home`;
  }

  get varTmp(): string {
    return `${this.dir}/vartmp`;
  }

  /** The same mounts, made writable; as they were where that cannot be done. */
  writable(mounts: string[]): string[] {
    const to = mounts.at(-1);
    // A cover stays as it is: copying a covered file in would be the opposite of hiding it.
    if (!to || mounts[0] === "--tmpfs" || (mounts[0] === "--ro-bind" && mounts[1] !== to)) return mounts;
    if (!statSync(to, { throwIfNoEntry: false })?.isDirectory()) {
      // A file has no overlay, so one of his home is copied in. The names are the box's own list, without spaces.
      if (!inside(to, homedir())) return mounts;
      this.copies.push(relative(homedir(), to));
      return [];
    }
    if (!canOverlay(to)) return mounts;
    const lowers = mounts.filter((_, i) => mounts[i - 1] === "--overlay-src");
    const n = this.count++;
    return [...(lowers.length ? lowers : [to]).flatMap((lower) => ["--overlay-src", lower]), "--overlay", `${this.dir}/u${n}`, `${this.dir}/w${n}`, to];
  }

  /** What goes between pasta and the box, once every mount has been asked for. */
  prefix(): string[] {
    return ["/bin/sh", "-c", SCRIPT, "sh", this.dir, String(this.count), ...this.copies, "--"];
  }
}
