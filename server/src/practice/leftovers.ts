// Practice copies and hidden runs are thrown away after use, and at start-up in case of a crash.
import fs from "node:fs";
import path from "node:path";
import type { Store } from "../store.ts";
import type { Snapshots } from "../snapshots.ts";

export const practiceRoot = (dataDir: string): string => path.join(dataDir, "copies");

/** Remove a folder of ours, also when a run in it took away its own right to write. Links are not followed. */
export function removeFolder(folder: string): void {
  const open = (dir: string) => {
    try {
      fs.chmodSync(dir, 0o700);
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) if (entry.isDirectory()) open(path.join(dir, entry.name));
    } catch {
      // gone, or not ours to open
    }
  };
  try {
    fs.rmSync(folder, { recursive: true, force: true });
  } catch {
    open(folder);
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

/** The project copies: one folder in each of ours. */
function copies(dataDir: string): string[] {
  const under = (dir: string) => {
    try {
      return fs.readdirSync(dir).map((name) => path.join(dir, name));
    } catch {
      return [];
    }
  };
  return under(practiceRoot(dataDir)).flatMap(under);
}

export function clearPractice(store: Store, snapshots: Snapshots): void {
  for (const session of store.listSessions(undefined, true)) if (session.hidden) store.removeSession(session.id);
  for (const project of store.listProjects(true)) {
    if (!project.hidden) continue;
    snapshots.forget(project.path);
    store.removeProject(project.id);
  }
  try {
    // Between two hidden runs no record names the copy.
    for (const copy of copies(fs.realpathSync(store.dir))) snapshots.forget(copy);
  } catch {
    // no data folder yet
  }
  try {
    removeFolder(practiceRoot(store.dir));
  } catch (err) {
    console.error("[fleet-ide] old practice copies could not be removed: " + String((err as Error).message || err));
  }
}
