// Undo for lost files: each goes back from its copy, and only where nothing of yours would be overwritten.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { atticOf, linkedOnTheWay, readManifest, type Held } from "./attic.ts";
import { NEW_KEPT, NO_COPY } from "./snapshots-standins.ts";
import type { FileChange, Restored } from "./snapshots.ts";

const NEW_THERE = "something new is there now";

export function bringBack(dataDir: string, project: string, turnId: string, files: FileChange[]): Restored {
  const result: Restored = { restored: [], kept: [] };
  if (!files.length) return result;
  const root = fs.realpathSync(project);
  const dir = path.join(atticOf(path.resolve(dataDir), root), turnId);
  const held = new Map(readManifest(dir)?.files.map((file) => [file.path, file]));
  for (const file of files) {
    let why: string | null;
    try {
      const found = held.get(file.path);
      why = file.status === "added" ? NEW_KEPT : !file.kept ? NO_COPY : !found?.copy ? "the saved copy is gone" : putBack(root, path.join(dir, found.copy), found);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      why = code === "EEXIST" || code === "ENOTDIR" ? NEW_THERE : "it could not be written (" + (code ?? (error as Error).message) + ")";
    }
    if (why) result.kept.push({ path: file.path, why });
    else result.restored.push(file.path);
  }
  return result;
}

function putBack(root: string, copy: string, held: Held): string | null {
  if (linkedOnTheWay(root, held.path)) return "a folder on the way is now a link";
  if (!fs.existsSync(copy)) return "the saved copy is gone";
  const file = path.join(root, held.path);
  let now: fs.BigIntStats | undefined;
  try {
    now = fs.lstatSync(file, { bigint: true });
  } catch (error) {
    if (!["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
  }
  // Put back once already (the times lose a little on the way).
  const gap = now ? now.mtimeNs - BigInt(held.mtime) : 0n;
  if (now?.isFile() && Number(now.size) === held.size && gap < 1_000_000n && gap > -1_000_000n) return null;
  if (held.after) {
    if (!now) return "you deleted it after this turn";
    if (!now.isFile() || Number(now.size) !== held.after.size || String(now.mtimeNs) !== held.after.mtime) return "you changed it after this turn";
  } else if (now) return NEW_THERE;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // A new file must not replace one that appears meanwhile; a changed one is swapped in whole.
  const to = held.after ? path.join(path.dirname(file), ".stolos-" + crypto.randomBytes(6).toString("hex")) : file;
  try {
    fs.copyFileSync(copy, to, fs.constants.COPYFILE_EXCL | fs.constants.COPYFILE_FICLONE);
    fs.chmodSync(to, held.mode);
    fs.utimesSync(to, new Date(), Number(BigInt(held.mtime)) / 1e9);
    if (to !== file) fs.renameSync(to, file);
  } finally {
    if (to !== file) fs.rmSync(to, { force: true });
  }
  return null;
}
