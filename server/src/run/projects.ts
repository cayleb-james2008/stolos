// The folders he works in: what is made ready when one is added, and cleared away when he takes it off the list.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProjectRec } from "../types.ts";
import type { Store } from "../store.ts";
import { vaultFolder } from "../vault-path.ts";
import { expandHome } from "../util.ts";
import type { Runs } from "./runs.ts";
import type { KnownProject } from "./which-project.ts";

export async function addProject(runs: Runs, folder: string): Promise<ProjectRec> {
  await runs.snapshots.fits(runs.store.projectFolder(folder));
  const project = runs.store.addProject(folder);
  runs.chats?.folders.welcome(project);
  await runs.chats?.refresh();
  // The first snapshot is the slow one, so it starts now and not with his first message.
  void runs.snapshots.take(project.path).catch(() => {});
  return project;
}

export async function removeProject(runs: Runs, id: string): Promise<boolean> {
  runs.onAsked();
  const folder = runs.store.getProject(id)?.path;
  const sessionIds = runs.store.listSessions(id, true).map((s) => s.id);
  for (const session of sessionIds) await runs.remove(session);
  if (folder) runs.chats?.folders.setAway(folder, true);
  if (!runs.store.removeProject(id)) return false;
  if (folder) await runs.snapshots.forget(folder);
  runs.learned.dropProject(id);
  runs.events.broadcast("project.removed", { id, sessionIds });
  return true;
}

/** Repositories in `~/Desktop` and `~/Work/projects`; any other folder there is a project only when a note says so. */
function workspaceFolders(home: string): { name: string; path: string }[] {
  const out: { name: string; path: string }[] = [];
  for (const root of [path.join(home, "Desktop"), path.join(home, "Work", "projects")]) {
    let names: string[] = [];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    for (const name of names) if (fs.existsSync(path.join(root, name, ".git"))) out.push({ name, path: path.join(root, name) });
  }
  return out;
}

/** What a note's head says: the folders in `paths:`, what else he calls it, and how much a mention of it weighs. */
function noteHead(file: string): { paths: string[]; aka: string[]; weight: number } {
  let text = "";
  try {
    text = fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  } catch {
    // an unreadable note has only its file name
  }
  const parts = text.split("\n");
  const end = parts[0] === "---" ? parts.indexOf("---", 1) : -1;
  const lines = end < 0 ? [] : parts.slice(1, end);
  const head = lines.join("\n");
  const value = (key: string) => new RegExp("^" + key + "[ \\t]*:(.*)$", "m").exec(head)?.[1]?.trim() ?? "";
  const unquote = (items: string[]) => items.map((item) => item.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const listed = value("paths");
  let paths = listed ? (listed.startsWith("[") && listed.endsWith("]") ? listed.slice(1, -1).split(",") : [listed]) : [];
  const at = lines.findIndex((line) => /^paths\s*:/.test(line));
  if (at >= 0 && !listed) {
    for (const line of lines.slice(at + 1)) {
      const item = /^\s+-\s+(.+?)\s*$/.exec(line);
      if (!item) break;
      paths.push(item[1]!);
    }
  }
  paths = unquote(paths);
  const stem = path.basename(file, ".md").split("-");
  const initials = stem.length > 3 ? [stem.map((word) => word[0]).join("")] : [];
  const aka = [value("name"), ...unquote(value("aka").split(/[,[\]]/)), ...paths.map((item) => path.basename(item)), ...initials].filter(Boolean);
  const asleep = ["archived", "scrapped", "parked", "done"].includes(value("status"));
  return { paths, aka, weight: (value("kind") === "tool" ? 0.35 : 1) * (asleep ? 0.7 : 1) };
}

/** The projects his words may name: those in the list, the vault's project notes, and (for a vault in his home) Desktop and Work repos. */
export function knownProjects(store: Store, opts?: { includeWorkspace?: boolean; home?: string }): KnownProject[] {
  const out: KnownProject[] = [];
  const byName = new Map<string, KnownProject>();
  let listed = 0;
  /** `real`: a folder that must be there, else the entry has a name and no folder. */
  const add = (name: string, folder: string | null, real: boolean, more: { aka?: string[]; weight?: number } = {}) => {
    const key = name.toLowerCase().replace(/[\s_-]+/g, "");
    if (!key) return;
    let dir = folder?.trim() ? path.resolve(expandHome(folder.trim())) : "";
    if (dir.toLowerCase().endsWith(".md")) dir = "";
    if (dir) {
      try {
        if (!fs.statSync(dir).isDirectory()) dir = "";
      } catch {
        if (real) dir = "";
      }
    }
    // A folder he added under his own name is still the one its note is about.
    const same = byName.get(key) ?? (dir ? out.slice(0, listed).find((project) => project.path === dir) : undefined);
    if (same) {
      same.aka = [...(same.aka ?? []), name, ...(more.aka ?? [])];
      same.weight = more.weight ?? same.weight;
      same.path ||= dir;
      return;
    }
    const entry = { name, path: dir, ...more };
    byName.set(key, entry);
    out.push(entry);
  };
  for (const project of store.listProjects()) add(project.name, project.path, false);
  listed = out.length;
  let vault: string | null = null;
  try {
    vault = vaultFolder(store.getVaultPath());
  } catch {
    vault = null;
  }
  const home = opts?.home ?? os.homedir();
  const inHomeVault = Boolean(vault && (vault === home || vault.startsWith(home + path.sep)));
  const scanWorkspace = opts?.includeWorkspace ?? inHomeVault;
  const noted = new Set<string>();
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
      const { paths, aka, weight } = noteHead(path.join(notes, file));
      for (const item of paths) noted.add(path.resolve(expandHome(item)));
      add(name, pickPath(name, paths), scanWorkspace, { aka, weight });
    }
  }
  // A repo a note already speaks for is not a project of its own.
  if (scanWorkspace) for (const ws of workspaceFolders(home)) if (!noted.has(ws.path)) add(ws.name, ws.path, true);
  return out;
}

// One folder is clear. With several, use the one named like the project; if none is, they are not one project.
function pickPath(name: string, paths: string[]): string | null {
  if (!paths.length) return null;
  if (paths.length === 1) return paths[0]!;
  const bases = paths.map((item) => path.basename(item).toLowerCase().replace(/[\s-]+/g, ""));
  if (bases.every((base) => base === bases[0])) return paths[0]!;
  const named = name.toLowerCase().replace(/[\s-]+/g, "");
  const at = bases.indexOf(named);
  return at >= 0 ? paths[at]! : null;
}
