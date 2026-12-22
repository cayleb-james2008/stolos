// The folders he works in: what is made ready when one is added, and cleared away when he takes it off the list.
import type { ProjectRec } from "../types.ts";
import type { Runs } from "./runs.ts";

export async function addProject(runs: Runs, folder: string): Promise<ProjectRec> {
  await runs.snapshots.fits(runs.store.projectFolder(folder));
  const project = runs.store.addProject(folder);
  // The first snapshot is the slow one, so it starts now and not with his first message.
  void runs.snapshots.take(project.path).catch(() => {});
  return project;
}

export async function removeProject(runs: Runs, id: string): Promise<boolean> {
  runs.onAsked();
  const folder = runs.store.getProject(id)?.path;
  const sessionIds = runs.store.listSessions(id, true).map((s) => s.id);
  for (const session of sessionIds) await runs.remove(session);
  if (!runs.store.removeProject(id)) return false;
  if (folder) await runs.snapshots.forget(folder);
  runs.learned.dropProject(id);
  runs.events.broadcast("project.removed", { id, sessionIds });
  return true;
}
