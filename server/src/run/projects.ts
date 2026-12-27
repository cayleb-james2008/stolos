// The folders he works in: what is made ready when one is added, and cleared away when he takes it off the list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProjectRec } from "../types.ts";
import type { Store } from "../store.ts";
import { vaultFolder } from "../vault-path.ts";
import { expandHome } from "../util.ts";
import { discoverWorkspaceProjects } from "../intake/voice-aliases.ts";
import type { Runs } from "./runs.ts";
import type { KnownProject } from "./which-project.ts";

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

// Paths listed in a note's head, or null when the head has no `paths:`.
function notePaths(file: string): string[] | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  } catch {
    return null;
  }
  const parts = text.split("\n");
  if (parts[0] !== "---") return null;
  const end = parts.indexOf("---", 1);
  if (end < 0) return null;
  const lines = parts.slice(1, end);
  const at = lines.findIndex((line) => /^paths\s*:/.test(line));
  if (at < 0) return null;
  const rest = lines[at]!.replace(/^paths\s*:/, "").trim();
  let items: string[];
  if (rest) {
    items = rest.startsWith("[") && rest.endsWith("]") ? rest.slice(1, -1).split(",") : [rest];
  } else {
    items = [];
    for (const line of lines.slice(at + 1)) {
      const item = /^\s+-\s+(.+?)\s*$/.exec(line);
      if (!item) break;
      items.push(item[1]!);
    }
  }
  return items.map((item) => item.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
}

/** The folders his words may name: projects in the list, vault project notes, and (for live home vaults) Desktop/Work repos. */
export function knownProjects(store: Store, opts?: { includeWorkspace?: boolean; home?: string }): KnownProject[] {
  const out: KnownProject[] = [];
  const seen = new Set<string>();
  const add = (name: string, folder: string, mustExistDir = false) => {
    const key = name.toLowerCase().replace(/[\s_-]+/g, "");
    const raw = folder.trim();
    if (!key || !raw || seen.has(key)) return;
    const resolved = path.resolve(expandHome(raw));
    if (resolved.toLowerCase().endsWith(".md")) return;
    try {
      const st = fs.statSync(resolved);
      if (!st.isDirectory()) return;
    } catch {
      if (mustExistDir) return;
    }
    seen.add(key);
    out.push({ name, path: resolved });
  };
  for (const project of store.listProjects()) add(project.name, project.path);
  let vault: string | null = null;
  try {
    vault = vaultFolder(store.getVaultPath());
  } catch {
    vault = null;
  }
  const home = opts?.home ?? os.homedir();
  const inHomeVault = Boolean(vault && (vault === home || vault.startsWith(home + path.sep)));
  const scanWorkspace = opts?.includeWorkspace ?? inHomeVault;

  if (vault) {
    const notes = path.join(vault, "projects");
    let files: string[] = [];
    try {
      files = fs.readdirSync(notes).filter((file) => file.endsWith(".md")).sort();
    } catch {
      files = [];
    }
    for (const file of files) {
      const name = file.slice(0, -3);
      const folder = pickPath(name, notePaths(path.join(notes, file)));
      if (folder) add(name, folder, scanWorkspace);
    }
    // For live home vaults, also expose actual workspace repos (~/Desktop, ~/Work/projects) — never bare .md notes.
    if (scanWorkspace) {
      for (const ws of discoverWorkspaceProjects(home)) add(ws.name, ws.path, true);
    }
  } else if (opts?.includeWorkspace) {
    for (const ws of discoverWorkspaceProjects(home)) add(ws.name, ws.path);
  }
  return out;
}

// One folder is clear. With several, use the one named like the project; if none is, they are not one project.
function pickPath(name: string, paths: string[] | null): string | null {
  if (!paths || !paths.length) return null;
  if (paths.length === 1) return paths[0]!;
  const bases = paths.map((item) => path.basename(item).toLowerCase().replace(/[\s-]+/g, ""));
  if (bases.every((base) => base === bases[0])) return paths[0]!;
  const named = name.toLowerCase().replace(/[\s-]+/g, "");
  const at = bases.indexOf(named);
  return at >= 0 ? paths[at]! : null;
}
