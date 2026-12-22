// What a snapshot does not store still has to show when it changes: secret-looking files, and what is too big to keep.
// Each gets a stand-in in the tree, made from its size, time and inode only. A secret one is never opened.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { committed, findSecretFiles, isMedia, isSecretPath } from "./secret-files.ts";
import { git, updateIndex } from "./snapshots-git.ts";
import type { Entry, Repo } from "./snapshots-git.ts";

const MB = 1024 * 1024;
/** `file` is the most one file may hold. `total` and `files` are for all that one snapshot takes in at once,
 *  where code and text up to `text` do not count: those are always stored. A folder with more than `names` files, or
 *  one that takes longer than `listing` ms to list, is refused: a home folder has millions, and would fill the disk. */
export const LIMITS = { file: 20 * MB, text: MB, total: 500 * MB, files: 5000, names: 250_000, listing: 15_000 };
export type Limits = typeof LIMITS;

export const NOT_SHOWN = "not shown, this file may hold keys";
export const NO_COPY = "no copy was kept of it";
export const NEW_KEPT = "it is new and no copy was kept, so it was not removed";
/** Beside a changed file that neither snapshot holds. */
export const NOTES = { added: "New. Undo leaves it where it is.", changed: "Changed. No copy was kept.", deleted: "Deleted. No copy was kept." };

type Kind = "secret" | "big";
const MARKS: Record<Kind, string> = { secret: "stolos-hidden\n", big: "stolos-big\n" };
const RECORDS: Record<Kind, string> = { secret: "hidden.json", big: "big.json" };
/** No stand-in is longer. */
const LONGEST = 100;

type Lstat = (name: string) => fs.BigIntStats | null;
export type Stored = { size: number; kind?: Kind };

const standIn = (kind: Kind, stat: fs.BigIntStats) => MARKS[kind] + stat.size + " " + stat.mtimeNs + " " + stat.ino + "\n";
const oidOf = (content: string) => crypto.createHash("sha1").update("blob " + content.length + "\0" + content).digest("hex");

/** What a blob stands in for and how big that is, or null when it is the file itself. */
export function readStandIn(content: Buffer): Required<Stored> | null {
  const text = content.subarray(0, LONGEST).toString("latin1");
  for (const kind of ["secret", "big"] as const) if (text.startsWith(MARKS[kind])) return { kind, size: parseInt(text.slice(MARKS[kind].length), 10) || 0 };
  return null;
}

/** The files stood in for right now, each with its stand-in. */
export function standing(repo: Pick<Repo, "shadow">, kind: Kind): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo.shadow, RECORDS[kind]), "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

export const forgetStanding = (repo: Repo) => Object.values(RECORDS).forEach((name) => fs.rmSync(path.join(repo.shadow, name), { force: true }));

/** The same walk the box uses to decide what to cover; a secret is usually ignored, so git alone would miss it. */
export async function walkSecrets(repo: Repo): Promise<string[]> {
  const found = await findSecretFiles(repo.root, 1000);
  return found.map((file) => path.relative(repo.root, file)).filter((name) => !repo.own || !name.startsWith(repo.own));
}

/** Takes the secret-looking names out of `paths` and puts back the committed ones, which are stored like any file. */
export async function secretStandIns(repo: Repo, paths: Set<string>, walked: string[], lstat: Lstat): Promise<void> {
  const known = standing(repo, "secret");
  const names = new Set([...walked, ...Object.keys(known), ...[...paths].filter(isSecretPath)]);
  for (const name of names) paths.delete(name);
  const tracked = committed(repo.root, [...names].map((name) => path.join(repo.root, name)));
  const files = new Map<string, string>();
  const drop: string[] = [];
  for (const name of names) {
    if (tracked.has(path.join(repo.root, name))) {
      paths.add(name);
      if (known[name]) drop.push(name);
      continue;
    }
    const stat = lstat(name);
    if (stat?.isFile() || stat?.isSymbolicLink()) files.set(name, standIn("secret", stat));
    else drop.push(name);
  }
  await place(repo, "secret", known, files, drop);
}

/** Takes out of `paths` what is too big, alone or with the rest. The smallest come first. What was left out once stays
 *  out until it changes: taken in later it would look like a change. `inside`: stored before, only to be read again. */
export async function bigStandIns(repo: Repo, paths: Set<string>, inside: Set<string>, limits: Limits, lstat: Lstat): Promise<void> {
  const known = standing(repo, "big");
  const left = new Map<string, string>();
  const drop: string[] = [];
  const asks: { name: string; size: number; content: string }[] = [];
  const store = (name: string) => {
    if (!known[name]) return;
    drop.push(name);
    paths.add(name);
  };
  for (const name of new Set([...Object.keys(known), ...paths])) {
    let stat: fs.BigIntStats | null = null;
    try {
      stat = lstat(name);
    } catch {
      // whoever stores it says what is wrong
    }
    if (!stat?.isFile()) {
      store(name);
      continue;
    }
    const content = standIn("big", stat);
    const size = Number(stat.size);
    if (size > limits.file || known[name] === content) left.set(name, content);
    else if (known[name] || (!inside.has(name) && (size > limits.text || isMedia(name)))) asks.push({ name, size, content });
  }
  asks.sort((a, b) => a.size - b.size);
  let bytes = 0;
  asks.forEach(({ name, size, content }, i) => {
    bytes += size;
    if (i >= limits.files || bytes > limits.total) left.set(name, content);
    else store(name);
  });
  for (const name of left.keys()) paths.delete(name);
  await place(repo, "big", known, left, drop);
}

/** A stand-in in the index for each of these files, and none any more for the dropped ones. */
async function place(repo: Repo, kind: Kind, known: Record<string, string>, files: Map<string, string>, drop: string[]): Promise<void> {
  const fresh = [...files].filter(([name, content]) => known[name] !== content);
  await updateIndex(repo, ["--force-remove"], drop);
  if (fresh.length) {
    // All in one go: with thousands of files, one git object at a time takes seconds.
    await git(repo, ["fast-import", "--quiet"], { input: fresh.map(([, content]) => "blob\ndata " + content.length + "\n" + content + "\n").join("") });
    await updateIndex(repo, ["--add", "--replace"], fresh.map(([name, content]) => "100644 " + oidOf(content) + "\t" + name), "--index-info");
    // Or git would open the file to see whether it still matches the stand-in.
    await updateIndex(repo, ["--skip-worktree"], fresh.map(([name]) => name));
  }
  if (fresh.length || drop.length) fs.writeFileSync(path.join(repo.shadow, RECORDS[kind]), JSON.stringify(Object.fromEntries(files)));
}

/** The size of every file in the list, by blob, and which of them are only stood in for. */
export async function storedIn(repo: Repo, list: Entry[]): Promise<Map<string, Stored>> {
  const found = new Map<string, Stored>();
  const oids = new Set(list.flatMap((entry) => [entry.oldOid, entry.newOid]).filter((oid) => /[^0]/.test(oid)));
  const lines = (names: string[]) => names.map((name) => name + "\n").join("");
  const sizes = (await git(repo, ["cat-file", "--batch-check=%(objectname) %(objectsize)"], { input: lines([...oids]) })).out.toString();
  for (const line of sizes.split("\n").filter(Boolean)) {
    const [oid, size] = line.split(" ") as [string, string];
    found.set(oid, { size: Number(size) || 0 });
  }
  const short = [...found].filter(([, blob]) => blob.size > 0 && blob.size <= LONGEST).map(([oid]) => oid);
  const { out } = await git(repo, ["cat-file", "--batch"], { input: lines(short) });
  for (let at = 0; at < out.length; ) {
    const start = out.indexOf(10, at) + 1;
    const [oid, , size] = out.toString("latin1", at, start - 1).split(" ") as [string, string, string];
    at = start + Number(size) + 1;
    const stands = readStandIn(out.subarray(start, at - 1));
    if (stands) found.set(oid, stands);
  }
  return found;
}

/** Whether either side of an entry is a stand-in. */
export function kindOf(stored: Map<string, Stored>, entry: Entry): Kind | undefined {
  const kinds = [stored.get(entry.oldOid)?.kind, stored.get(entry.newOid)?.kind];
  return kinds.includes("secret") ? "secret" : kinds.includes("big") ? "big" : undefined;
}
