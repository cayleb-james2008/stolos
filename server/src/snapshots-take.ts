// Bring the shadow index up to date with the project's files and write it as a tree.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git, nulList, TooMany, updateIndex } from "./snapshots-git.ts";
import { bigStandIns, forgetStanding, secretStandIns, walkSecrets } from "./snapshots-standins.ts";
import type { Limits } from "./snapshots-standins.ts";
import type { GitOptions, Repo } from "./snapshots-git.ts";

export const shadowOf = (dataDir: string, root: string) => path.join(dataDir, "shadow", crypto.createHash("sha256").update(root).digest("hex").slice(0, 32) + ".git");

/** What existed at take time but is not in the tree, not even as a stand-in. */
export type Unstored = { ignored: string[]; skipped: string[] };

/** Last tree written for each shadow index, so an unchanged project costs no write-tree. */
const written = new Map<string, { stamp: string; tree: string }>();

export async function takeTree(repo: Repo, limits: Limits): Promise<{ tree: string; skipped: string[] }> {
  const lock = path.join(repo.shadow, "index.lock");
  fs.rmSync(lock, { force: true }); // ours alone, so a leftover lock is from a killed run
  try {
    return await update(repo, limits);
  } catch (error) {
    if (error instanceof TooMany) throw error;
    // A damaged index or a missing object: rebuild from the files.
    for (const name of ["index", "young.json"]) fs.rmSync(path.join(repo.shadow, name), { force: true });
    forgetStanding(repo);
    fs.rmSync(lock, { force: true });
    written.delete(repo.shadow);
    return await update(repo, limits);
  }
}

async function update(repo: Repo, limits: Limits): Promise<{ tree: string; skipped: string[] }> {
  const skipped = new Set<string>();
  const before = stamp(repo);
  const started = Math.floor(Date.now() / 1000);
  // git compares file times only to the second, so a file written in the second we read it can change again unseen.
  // Forget those entries and read them again, whatever git would say.
  const young = readYoung(repo);
  await remove(repo, young);
  const read = new Set<string>();
  // These walk the whole project and none of them writes, so run them side by side.
  const stop = new AbortController();
  const [paths, ignored, tracked, secrets] = await Promise.all([
    unlike(repo, limits, skipped),
    list(repo, ["-o", "-i", "--directory"], { signal: stop.signal }),
    trackedButIgnored(repo),
    walkSecrets(repo),
  ]).catch((error) => {
    stop.abort();
    throw error;
  });
  for (const name of [...tracked, ...young]) paths.add(name);
  const links = new Map<string, boolean>();
  const look = (name: string) => lstatIn(repo, name, links);
  await secretStandIns(repo, paths, secrets, look);
  await bigStandIns(repo, paths, new Set(young), limits, look);
  await store(repo, paths, skipped, read);

  // A file written while we read it shows up as modified: take it once more, then give up on it.
  if (stamp(repo) !== before) {
    let moved = (await list(repo, ["-m"])).paths;
    if (moved.length) {
      await store(repo, new Set(moved), skipped, read);
      moved = (await list(repo, ["-m"])).paths;
      for (const name of moved) skipped.add(name);
      await remove(repo, moved);
    }
  }

  writeYoung(repo, [...read].filter((name) => isYoung(repo, name, started)));

  const tree = await writeTree(repo);
  note(repo, tree, { ignored: onlyMatched(ignored.paths), skipped: [...skipped] });
  return { tree, skipped: [...skipped].sort() };
}

/** What is new, changed or gone since the last snapshot; at first that is every file. */
export async function unlike(repo: Repo, limits: Limits, skipped = new Set<string>()): Promise<Set<string>> {
  const until = performance.now() + limits.listing;
  const found = await list(repo, ["-o", "-m", "-d", "-t"], { timeout: limits.listing });
  // On a busy computer it can end before it is stopped; it took too long all the same.
  if (performance.now() > until) throw new TooMany();
  const paths = new Set<string>();
  for (const item of found.paths) {
    const name = item.slice(2);
    if (name.endsWith("/")) for (const inner of await nestedFiles(repo, name, until, skipped)) paths.add(inner);
    else paths.add(name);
    if (paths.size > limits.names) throw new TooMany();
  }
  for (const dir of found.unreadable) skipped.add(dir);
  return paths;
}

function isYoung(repo: Repo, name: string, started: number): boolean {
  try {
    const stat = lstatIn(repo, name);
    return !!stat && stat.ctimeNs >= BigInt(started - 1) * 1_000_000_000n;
  } catch {
    return false;
  }
}

async function list(repo: Repo, flags: string[], options: GitOptions = {}): Promise<{ paths: string[]; unreadable: string[] }> {
  const { out, err } = await git(repo, ["ls-files", "-z", "--exclude-standard", ...repo.flags, ...flags], { workTree: repo.root, index: path.join(repo.shadow, "index"), ...options });
  const unreadable = [...err.matchAll(/could not open directory '(.+)': /g)].map((m) => m[1]!);
  return { paths: nulList(out), unreadable };
}

/** git reports a repository inside the project as one folder. List its files with an empty index, under its own ignore rules. */
async function nestedFiles(repo: Repo, dir: string, until: number, skipped: Set<string>): Promise<string[]> {
  const timeout = Math.floor(until - performance.now());
  if (timeout <= 0) throw new TooMany();
  try {
    const inner = await list(repo, ["-o"], { workTree: path.join(repo.root, dir), index: path.join(repo.shadow, "no-index"), timeout });
    const files: string[] = [];
    for (const name of inner.paths) {
      if (name.endsWith("/")) for (const file of await nestedFiles(repo, dir + name, until, skipped)) files.push(file);
      else files.push(dir + name);
    }
    return files;
  } catch (error) {
    if (error instanceof TooMany) throw error;
    skipped.add(dir);
    return [];
  }
}

/** Files the project tracks even though its ignore rules match them: undo has to cover those too. */
async function trackedButIgnored(repo: Repo): Promise<string[]> {
  if (!repo.projectIndex) return [];
  try {
    return (await list(repo, ["-c", "-i"], { index: repo.projectIndex })).paths;
  } catch {
    return []; // a broken project index must not stop a snapshot
  }
}

async function store(repo: Repo, paths: Set<string>, skipped: Set<string>, read: Set<string>): Promise<void> {
  const add: string[] = [];
  const gone: string[] = [];
  const links = new Map<string, boolean>();
  for (const name of paths) {
    if (name.includes("\uFFFD")) {
      skipped.add(name); // not valid UTF-8, so the name cannot be passed back to git
      continue;
    }
    try {
      const stat = lstatIn(repo, name, links);
      if (!stat || !(stat.isFile() || stat.isSymbolicLink())) gone.push(name);
      else {
        if (stat.isFile()) fs.accessSync(path.join(repo.root, name), fs.constants.R_OK);
        add.push(name);
      }
    } catch {
      skipped.add(name);
      gone.push(name);
    }
  }
  await remove(repo, gone);
  if (!add.length) return;
  for (const name of add) read.add(name);
  writeYoung(repo, [...read]); // recorded before reading, so a killed run cannot lose it
  const addNames = (flags: string[], names: string[]) => updateIndex(repo, ["--add", "--replace", ...flags], names);
  try {
    await addNames([], add);
  } catch {
    // One file vanished or shrank mid-read and git dropped the whole batch: go one at a time.
    for (const name of add) {
      await addNames(["--remove"], [name]).catch(async () => {
        skipped.add(name);
        await remove(repo, [name]);
      });
    }
  }
}

/** The file's own status, or null when it is not there or only reachable through a linked folder. */
function lstatIn(repo: Repo, name: string, links = new Map<string, boolean>()): fs.BigIntStats | null {
  const parent = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf("/")));
  const linked = (dir: string): boolean => {
    if (!dir) return false;
    let known = links.get(dir);
    if (known === undefined) {
      known = linked(parent(dir)) || !!lstat(repo.root + "/" + dir)?.isSymbolicLink();
      links.set(dir, known);
    }
    return known;
  };
  return linked(parent(name)) ? null : lstat(repo.root + "/" + name);
}

function lstat(file: string): fs.BigIntStats | null {
  try {
    return fs.lstatSync(file, { bigint: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

const remove = (repo: Repo, names: string[]) => updateIndex(repo, ["--force-remove"], names);

function readYoung(repo: Repo): string[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo.shadow, "young.json"), "utf8")) as string[];
  } catch {
    return [];
  }
}

const writeYoung = (repo: Repo, names: string[]) => fs.writeFileSync(path.join(repo.shadow, "young.json"), JSON.stringify(names));

/** git replaces the index file when it changes it. */
function stamp(repo: Repo): string {
  const stat = fs.statSync(path.join(repo.shadow, "index"), { bigint: true, throwIfNoEntry: false });
  return stat ? stat.ino + ":" + stat.mtimeNs + ":" + stat.size : "";
}

async function writeTree(repo: Repo): Promise<string> {
  const now = stamp(repo);
  const last = written.get(repo.shadow);
  if (now && last?.stamp === now && fs.existsSync(path.join(repo.shadow, "unstored", last.tree))) return last.tree;
  const tree = (await git(repo, ["write-tree"], { index: path.join(repo.shadow, "index") })).out.toString().trim();
  written.set(repo.shadow, { stamp: stamp(repo), tree });
  return tree;
}

/** git lists a folder both whole and file by file when only the files match a rule: then the folder itself is not ignored. */
function onlyMatched(ignored: string[]): string[] {
  const sorted = [...ignored].sort();
  return sorted.filter((name, i) => !(name.endsWith("/") && sorted[i + 1]?.startsWith(name)));
}

/** Remember what existed but is not in the tree, so that undo never deletes it as if the turn had made it. */
function note(repo: Repo, tree: string, seen: Unstored): void {
  const known = readUnstored(repo, tree);
  const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
  const merged: Unstored = { ignored: union(known.ignored, seen.ignored), skipped: union(known.skipped, seen.skipped) };
  const file = path.join(repo.shadow, "unstored", tree);
  if (fs.existsSync(file) && merged.ignored.length === known.ignored.length && merged.skipped.length === known.skipped.length) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + ".new", JSON.stringify(merged));
  fs.renameSync(file + ".new", file);
}

export function readUnstored(repo: Pick<Repo, "shadow">, tree: string): Unstored {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo.shadow, "unstored", tree), "utf8")) as Unstored;
  } catch {
    return { ignored: [], skipped: [] };
  }
}

/** Entries ending in a slash stand for everything inside that folder. */
export function isUnder(names: string[], file: string): boolean {
  return names.some((name) => (name.endsWith("/") ? file.startsWith(name) : name === file));
}
