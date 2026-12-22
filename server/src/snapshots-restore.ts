// Going back to a snapshot: in the project itself, one careful file at a time, or in a copy of it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { entries, git } from "./snapshots-git.ts";
import type { Entry, Repo } from "./snapshots-git.ts";
import { isUnder, readUnstored } from "./snapshots-take.ts";
import { kindOf, NEW_KEPT, NO_COPY, NOT_SHOWN, storedIn } from "./snapshots-standins.ts";

export type PatchPlan = { write: { path: string; mode: number; blob: string }[]; remove: string[] };
export type Restored = { restored: string[]; kept: { path: string; why: string }[] };

const notSavedIn = (repo: Repo, tree: string) => {
  const { skipped, ignored } = readUnstored(repo, tree);
  return [...skipped, ...ignored];
};

/** Put the to version back for every file that is still exactly as in from. Anything changed since is left alone and named. */
export async function restore(repo: Repo, from: string, to: string, files?: string[], skip?: string[]): Promise<Restored> {
  const wanted = files && new Set(files);
  const left = skip && new Set(skip);
  const list = (await entries(repo, from, to)).filter((e) => (!wanted || wanted.has(e.path)) && !left?.has(e.path));
  const stored = await storedIn(repo, list);
  const notSaved = notSavedIn(repo, to);
  const result: Restored = { restored: [], kept: [] };
  // Removals first, so a folder that has to become a file again is already empty.
  list.sort((a, b) => Number(a.status !== "D") - Number(b.status !== "D"));
  for (const entry of list) {
    const kind = kindOf(stored, entry);
    if (kind) {
      result.kept.push({ path: entry.path, why: kind === "secret" ? NOT_SHOWN : entry.status === "D" ? NEW_KEPT : NO_COPY });
      continue;
    }
    // A path that was a file and is a folder again in the wanted version is already as wanted.
    const folder = entry.status === "D" && list.some((e) => e.status === "A" && e.path.startsWith(entry.path + "/"));
    if (folder && fs.lstatSync(path.join(repo.root, entry.path), { throwIfNoEntry: false })?.isDirectory()) {
      result.restored.push(entry.path);
      continue;
    }
    const why = await putBack(repo, entry, notSaved).catch((error: NodeJS.ErrnoException) => "it could not be written (" + (error.code ?? error.message) + ")");
    if (why) result.kept.push({ path: entry.path, why });
    else result.restored.push(entry.path);
  }
  return result;
}

/** What a copy of the project needs written and removed to go from one snapshot to another. */
export async function plan(repo: Repo, from: string, to: string): Promise<PatchPlan> {
  const list = await entries(repo, from, to);
  const stored = await storedIn(repo, list);
  const notSaved = notSavedIn(repo, to);
  return {
    write: list.filter((e) => e.status !== "D" && !kindOf(stored, e)).map((e) => ({ path: e.path, mode: parseInt(e.newMode, 8), blob: e.newOid })),
    // A big file that came later goes: this is only ever a copy.
    remove: list.filter((e) => e.status === "D" && kindOf(stored, e) !== "secret" && !isUnder(notSaved, e.path)).map((e) => e.path),
  };
}

/** Write that difference into a copy; `only` picks the files. */
export async function applyTo(repo: Repo, dir: string, from: string, to: string, only: (file: string) => boolean): Promise<void> {
  const { write, remove } = await plan(repo, from, to);
  const target = path.resolve(dir);
  for (const file of remove.filter(only)) {
    if (linkOnTheWay(target, file)) continue;
    fs.rmSync(path.join(target, file), { force: true });
    removeEmptyParents(target, file);
  }
  for (const item of write.filter((w) => only(w.path))) {
    if (linkOnTheWay(target, item.path)) throw new Error("a link is in the way of " + item.path);
    const content = (await git(repo, ["cat-file", "blob", item.blob])).out;
    writeEntry(path.join(target, item.path), item.mode, content);
  }
}

type OnDisk = { mode: string; oid: string } | null;

function onDisk(file: string): OnDisk {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(file);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
  if (!stat.isFile() && !stat.isSymbolicLink()) return { mode: "other", oid: "" };
  const content = stat.isFile() ? fs.readFileSync(file) : fs.readlinkSync(file, "buffer");
  const oid = crypto.createHash("sha1").update("blob " + content.length + "\0").update(content).digest("hex");
  return { mode: stat.isSymbolicLink() ? "120000" : stat.mode & 0o100 ? "100755" : "100644", oid };
}

const matches = (found: OnDisk, mode: string, oid: string) => (mode === "000000" ? !found : found?.mode === mode && found.oid === oid);

/** Returns why the file was left alone, or null when it now matches the wanted version. */
async function putBack(repo: Repo, entry: Entry, notSaved: string[]): Promise<string | null> {
  const file = path.join(repo.root, entry.path);
  if (linkOnTheWay(repo.root, entry.path)) return "a folder on the way is now a link";
  const found = onDisk(file);
  if (matches(found, entry.newMode, entry.newOid)) return null;
  if (!matches(found, entry.oldMode, entry.oldOid)) {
    if (!found) return "you deleted it after this turn";
    return entry.status === "D" || entry.status === "M" || entry.status === "T" ? "you changed it after this turn" : "something new is there now";
  }
  if (entry.status === "D") {
    if (isUnder(notSaved, entry.path)) return "it was already there before this turn, but no copy was saved";
    fs.unlinkSync(file);
    removeEmptyParents(repo.root, entry.path);
    return null;
  }
  const content = await git(repo, ["cat-file", "blob", entry.newOid]).then((r) => r.out, () => null);
  if (!content) return "the saved copy is gone";
  writeEntry(file, parseInt(entry.newMode, 8), content);
  return null;
}

/** Write through a temp file and rename, keeping the permissions an existing file already has. */
function writeEntry(file: string, mode: number, content: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), ".stolos-" + crypto.randomBytes(6).toString("hex"));
  try {
    if (mode === 0o120000) fs.symlinkSync(content, temp);
    else {
      const executable = mode === 0o100755;
      fs.writeFileSync(temp, content, { flag: "wx", mode: executable ? 0o777 : 0o666 });
      const before = fs.lstatSync(file, { throwIfNoEntry: false });
      if (before?.isFile()) {
        const bits = before.mode & 0o777;
        fs.chmodSync(temp, executable ? bits | ((bits & 0o444) >> 2) : bits & ~0o111);
      }
    }
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function linkOnTheWay(root: string, file: string): boolean {
  let current = root;
  for (const part of file.split("/").slice(0, -1)) {
    current = path.join(current, part);
    if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) return true;
  }
  return false;
}

function removeEmptyParents(root: string, file: string): void {
  for (let dir = path.dirname(file); dir !== "."; dir = path.dirname(dir)) {
    try {
      fs.rmdirSync(path.join(root, dir));
    } catch {
      return;
    }
  }
}
