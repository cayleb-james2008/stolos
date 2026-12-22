// Secret-looking files that are not stored still have to show when they change. Each gets a stand-in in the tree,
// made from its size, time and inode only; the file itself is never opened.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { committed, findSecretFiles, isSecretPath } from "./secret-files.ts";
import { updateIndex } from "./snapshots-git.ts";
import type { Repo } from "./snapshots-git.ts";

export const NOT_SHOWN = "not shown, this file may hold keys";
const MARK = "stolos-hidden\n";

export const isStandIn = (content: Buffer) => content.subarray(0, MARK.length).toString() === MARK;

/** The same walk the box uses to decide what to cover; a secret is usually ignored, so git alone would miss it. */
export async function walkSecrets(repo: Repo): Promise<string[]> {
  const found = await findSecretFiles(repo.root, 1000);
  return found.map((file) => path.relative(repo.root, file)).filter((name) => !repo.own || !name.startsWith(repo.own));
}

/**
 * Takes the secret-looking names out of paths, puts back the committed ones to be stored like any file,
 * and keeps a stand-in in the index for every other one. Returns the names that have a stand-in.
 */
export async function standIns(repo: Repo, paths: Set<string>, walked: string[], lstat: (name: string) => fs.BigIntStats | null): Promise<string[]> {
  const record = path.join(repo.shadow, "hidden.json");
  const known = readRecord(record);
  const names = new Set([...walked, ...Object.keys(known), ...[...paths].filter(isSecretPath)]);
  for (const name of names) paths.delete(name);
  const tracked = committed(repo.root, [...names].map((name) => path.join(repo.root, name)));
  const next: Record<string, string> = {};
  const drop: string[] = [];
  const fresh: string[] = [];
  for (const name of names) {
    if (tracked.has(path.join(repo.root, name))) {
      paths.add(name);
      if (known[name]) drop.push(name);
      continue;
    }
    const stat = lstat(name);
    if (!stat || !(stat.isFile() || stat.isSymbolicLink())) {
      drop.push(name);
      continue;
    }
    next[name] = writeBlob(repo, Buffer.from(MARK + stat.size + " " + stat.mtimeNs + " " + stat.ino + "\n"));
    if (next[name] !== known[name]) fresh.push(name);
  }
  await updateIndex(repo, ["--force-remove"], drop);
  if (fresh.length) {
    await updateIndex(repo, ["--add", "--replace"], fresh.map((name) => "100644 " + next[name] + "\t" + name), "--index-info");
    // Or git would open the file to see whether it still matches the stand-in.
    await updateIndex(repo, ["--skip-worktree"], fresh);
  }
  if (fresh.length || drop.length) fs.writeFileSync(record, JSON.stringify(next));
  return Object.keys(next);
}

function readRecord(file: string): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

/** A loose git object, written here so that each stand-in does not cost a git call. */
function writeBlob(repo: Repo, content: Buffer): string {
  const object = Buffer.concat([Buffer.from("blob " + content.length + "\0"), content]);
  const oid = crypto.createHash("sha1").update(object).digest("hex");
  const file = path.join(repo.shadow, "objects", oid.slice(0, 2), oid.slice(2));
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + ".new", zlib.deflateSync(object));
    fs.renameSync(file + ".new", file);
  }
  return oid;
}
