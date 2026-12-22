// Private copies of the files a snapshot leaves out (ignored by Git, or too big), so losing one can be shown and undone.
import fs from "node:fs";
import path from "node:path";
import { git, nulList, openRepo } from "./snapshots-git.ts";
import { NOTES, standing } from "./snapshots-standins.ts";
import { readUnstored, shadowOf } from "./snapshots-take.ts";
import { isSecretPath } from "./secret-files.ts";
import type { FileChange } from "./snapshots.ts";
import type { Facts } from "./verdict.ts";

const MAX_FILES = 5000;
const BUDGET_MS = 300;
// Where the disk cannot share blocks between copies, only small files are worth the time and space.
const SMALL = 1024 * 1024;
const SMALL_TOTAL = 50 * SMALL;
const TURNS_KEPT = 20;
/** Come and go with the program that uses them. */
const PASSING = /(?:\.(?:pid|lock|tmp|swp)|-(?:wal|shm|journal))$/;
/** Made again by installing or building, so not worth copying. */
const LEFT_OUT = new Set("node_modules .venv venv target dist build out .next .turbo .cache __pycache__ .pytest_cache .mypy_cache .ruff_cache .gradle coverage .git".split(" "));

/** `big`: the snapshot holds only a stand-in, which tells whether it changed. */
export type Held = { path: string; size: number; mtime: string; mode: number; copy: string | null; ignored: boolean; big?: boolean; after?: { size: number; mtime: string } };
export type Manifest = { at: number; files: Held[] };

export const atticOf = (dataDir: string, root: string) => shadowOf(dataDir, root).replace(/\.git$/, ".attic");

/** Whether a folder on the way to the file is a link: what lies behind one is not this project's. */
export function linkedOnTheWay(root: string, file: string, known = new Map<string, boolean>()): boolean {
  let current = root;
  for (const part of file.split("/").slice(0, -1)) {
    current = path.join(current, part);
    let link = known.get(current);
    if (link === undefined) known.set(current, (link = !!fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()));
    if (link) return true;
  }
  return false;
}

export class Hold {
  readonly files: Held[] = [];
  private noClone = new Set<bigint>();
  private small = 0;
  private dataDir: string;
  private root: string;
  private dir: string;

  constructor(dataDir: string, root: string, turnId: string) {
    this.dataDir = dataDir;
    this.root = root;
    this.dir = path.join(atticOf(dataDir, root), turnId);
  }

  /** Stops at the budget: whatever was reached is protected. */
  async fill(tree: string): Promise<void> {
    const deadline = performance.now() + BUDGET_MS;
    const full = () => this.files.length >= MAX_FILES || performance.now() > deadline;
    const repo = { shadow: shadowOf(this.dataDir, this.root) };
    const noted = readUnstored(repo, tree);
    const inside = path.relative(this.root, this.dataDir);
    const own = inside && !inside.startsWith("..") ? inside + "/" : null;
    const left = (folders: string[]) => folders.some((name) => LEFT_OUT.has(name));
    const seen = new Set<string>();
    const links = new Map<string, boolean>();
    const folders: { name: string; ignored: boolean }[] = [];
    let looked = 0;
    const take = async (name: string, ignored: boolean, big?: boolean) => {
      if (++looked % 128 === 0) await new Promise((resolve) => setImmediate(resolve));
      if (seen.has(name) || isSecretPath(name) || (own && name.startsWith(own))) return;
      seen.add(name);
      try {
        const file = path.join(this.root, name);
        const stat = fs.lstatSync(file, { bigint: true });
        if (!stat.isFile()) return;
        const size = Number(stat.size);
        this.files.push({ path: name, size, mtime: String(stat.mtimeNs), mode: Number(stat.mode) & 0o777, copy: this.copy(file, size, stat.dev), ignored, big });
      } catch {
        // gone or closed to us: less is protected
      }
    };
    const names: { name: string; ignored: boolean; big?: boolean }[] = [
      ...noted.ignored.map((name) => ({ name, ignored: true })),
      ...noted.skipped.map((name) => ({ name, ignored: false })),
      ...Object.keys(standing(repo, "big")).map((name) => ({ name, ignored: false, big: true })),
    ];
    // Single files first, nearest the top first: a huge folder must not use up the budget before them.
    names.sort((a, b) => a.name.split("/").length - b.name.split("/").length);
    for (const { name, ignored, big } of names) {
      if (full()) break;
      const parts = name.split("/").slice(0, -1);
      if (left(parts) || linkedOnTheWay(this.root, name.replace(/\/$/, ""), links)) continue;
      if (name.endsWith("/")) folders.push({ name, ignored });
      else await take(name, ignored, big);
    }
    for (let i = 0; i < folders.length && !full(); i++) {
      const { name, ignored } = folders[i]!;
      try {
        if (!fs.lstatSync(path.join(this.root, name.slice(0, -1))).isDirectory()) continue;
        const open = fs.opendirSync(path.join(this.root, name));
        try {
          for (let entry = open.readSync(); entry && !full(); entry = open.readSync()) {
            if (entry.isDirectory()) {
              if (!LEFT_OUT.has(entry.name)) folders.push({ name: name + entry.name + "/", ignored });
            } else if (entry.isFile()) await take(name + entry.name, ignored);
          }
        } finally {
          open.closeSync();
        }
      } catch {
        // unreadable folder: less is protected
      }
    }
    // Kept from the start, so a turn killed before its end can still settle what it held.
    if (this.files.length) {
      try {
        fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
        this.write(this.files);
      } catch {
        // less is protected
      }
    }
  }

  private copy(file: string, size: number, device: bigint): string | null {
    const name = String(this.files.length);
    const to = path.join(this.dir, name);
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    if (!this.noClone.has(device)) {
      try {
        fs.copyFileSync(file, to, fs.constants.COPYFILE_FICLONE_FORCE);
        return name;
      } catch {
        this.noClone.add(device);
        fs.rmSync(to, { force: true });
      }
    }
    if (size > SMALL || this.small + size > SMALL_TOTAL) return null;
    try {
      fs.copyFileSync(file, to);
      this.small += size;
      return name;
    } catch {
      fs.rmSync(to, { force: true });
      return null;
    }
  }

  /** The turn's changes with every lost file added; only the copies those need stay on disk. */
  async settle(changes: FileChange[], start: string): Promise<FileChange[]> {
    try {
      const links = new Map<string, boolean>();
      const other = new Set(changes.map((change) => change.path));
      let lost: (Held & { status: "changed" | "deleted" })[] = [];
      for (const held of this.files) {
        if (held.big && !other.has(held.path)) continue;
        const now = this.look(held.path, links);
        if (now === null) lost.push({ ...held, status: "deleted" });
        // An ignored file that only changed is a log or a running program's data: never reported, never put back.
        else if (now && held.big) lost.push({ ...held, status: "changed", after: { size: Number(now.size), mtime: String(now.mtimeNs) } });
      }
      if (lost.length) {
        // What the start snapshot holds itself is already shown and undone from there.
        const stored = await this.stored(start).catch(() => new Set<string>());
        lost = lost.filter((held) => held.big || !stored.has(held.path));
        // A database's side files matter only when the database went with them.
        const gone = new Set(lost.map((held) => held.path));
        lost = lost.filter(({ path: name }) => {
          const main = name.replace(/-(?:wal|shm|journal)$/, "");
          return !PASSING.test(name) || (main !== name && gone.has(main));
        });
      }
      try {
        if (lost.some((held) => held.copy)) this.save(lost);
        else this.drop();
      } catch {
        // The loss is still told, only without a way back.
        this.drop();
        lost = lost.map((held) => ({ ...held, copy: null }));
      }
      const names = new Set(lost.map((held) => held.path));
      return [
        ...changes.filter((change) => !names.has(change.path)),
        ...lost.map((held) => ({ path: held.path, status: held.status, added: 0, removed: 0, binary: true, size: held.size, kept: !!held.copy, note: noteFor(held) })),
      ];
    } catch {
      this.drop();
      return changes;
    }
  }

  drop(): void {
    remove(this.dir);
  }

  /** null when the file is no longer there, undefined when that cannot be told. */
  private look(file: string, links: Map<string, boolean>): fs.BigIntStats | null | undefined {
    try {
      if (linkedOnTheWay(this.root, file, links)) return null;
      const stat = fs.lstatSync(path.join(this.root, file), { bigint: true });
      return stat.isFile() ? stat : null;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      return code === "ENOENT" || code === "ENOTDIR" ? null : undefined;
    }
  }

  private async stored(tree: string): Promise<Set<string>> {
    const repo = await openRepo(shadowOf(this.dataDir, this.root), this.root, this.dataDir);
    return new Set(nulList((await git(repo, ["ls-tree", "-r", "-z", "--name-only", tree])).out));
  }

  private write(files: Held[]): void {
    fs.writeFileSync(path.join(this.dir, "manifest.json"), JSON.stringify({ at: Date.now(), files } satisfies Manifest), { mode: 0o600 });
  }

  private save(lost: Held[]): void {
    const needed = new Set(lost.map((held) => held.copy));
    for (const name of fs.readdirSync(this.dir)) if (!needed.has(name)) fs.rmSync(path.join(this.dir, name), { force: true });
    this.write(lost);
    const base = path.dirname(this.dir);
    const turns = fs.readdirSync(base).flatMap((name) => {
      const found = readManifest(path.join(base, name));
      return found ? [{ name, at: found.at }] : [];
    });
    for (const old of turns.sort((a, b) => b.at - a.at).slice(TURNS_KEPT)) remove(path.join(base, old.name));
  }
}

function noteFor(held: Held & { status: "changed" | "deleted" }): string {
  if (!held.copy) return NOTES[held.status];
  if (held.status === "changed") return "Changed. Too big to show; Undo puts it back.";
  return "Deleted. " + (held.ignored ? "Git ignores this file; " : "") + "Undo brings it back.";
}

/** Never fails a turn: on any error less is protected. */
export async function holdUnstored(dataDir: string, project: string, tree: string, turnId: string): Promise<Hold | null> {
  try {
    const hold = new Hold(dataDir, fs.realpathSync(project), turnId);
    await hold.fill(tree).catch(() => {});
    return hold;
  } catch {
    return null;
  }
}

/** The hold a killed turn left behind, from the manifest written when it began. */
export function reopenHold(dataDir: string, project: string, turnId: string): Hold | null {
  try {
    const root = fs.realpathSync(project);
    const manifest = readManifest(path.join(atticOf(dataDir, root), turnId));
    if (!manifest) return null;
    const hold = new Hold(dataDir, root, turnId);
    hold.files.push(...manifest.files);
    return hold;
  } catch {
    return null;
  }
}

/** A lost file is not in either snapshot, so their equal names must not read as "no files changed". */
export function withLost(facts: Facts, files: FileChange[]): Facts {
  if (!files.some((file) => file.note)) return facts;
  const end = facts.end + "+lost";
  return { ...facts, end, checks: facts.checks?.map((check) => (check.after === facts.end ? { ...check, after: end } : check)) };
}

export function readManifest(dir: string): Manifest | null {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")) as Manifest;
  } catch {
    return null;
  }
}

/** A turn's folder, and the project's once it is empty. */
function remove(dir: string): void {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmdirSync(path.dirname(dir));
  } catch {
    // other turns are still in it
  }
}

/** At start: copies that no recorded turn needs are what a crash left behind. */
export function sweep(dataDir: string, recorded: Set<string>): void {
  try {
    const shadow = path.join(dataDir, "shadow");
    for (const name of fs.readdirSync(shadow)) {
      if (!name.endsWith(".attic")) continue;
      for (const turn of fs.readdirSync(path.join(shadow, name))) if (!recorded.has(turn)) remove(path.join(shadow, name, turn));
    }
  } catch {
    // nothing was ever held
  }
}
