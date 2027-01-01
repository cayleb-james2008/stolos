// Which project of Stolos a chat of OpenCode belongs to: the repository its folder is in, or else the folder itself.
// A folder that is in the list only for its chats is a guest there.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inside } from "../box-git.ts";
import type { Store } from "../store.ts";
import type { ProjectRec } from "../types.ts";
import { uid } from "../util.ts";

const FRESH = 600_000;

export class ChatFolders {
  private store: Store;
  private roots = new Map<string, { at: number; root: string | null }>();

  constructor(store: Store) {
    this.store = store;
  }

  /** Null for a folder that is gone, outside his home or secret, and for one in the computer's own scratch folder. */
  private root(folder: string): string | null {
    const known = this.roots.get(folder);
    if (known && Date.now() - known.at < FRESH) return known.root;
    let root: string | null = null;
    try {
      const real = this.store.projectFolder(folder);
      const home = fs.realpathSync(os.homedir());
      if (this.store.state.projects.some((p) => p.path === real)) return real;
      if (!inside(real, fs.realpathSync(os.tmpdir()))) {
        root = real;
        for (let at = real; at !== home && inside(at, home); at = path.dirname(at)) if (fs.existsSync(path.join(at, ".git"))) { root = at; break; }
      }
    } catch {
      // not a folder a project can be
    }
    this.roots.set(folder, { at: Date.now(), root });
    return root;
  }

  /** The project to show it under. Null when it has none, or when he took that folder off the list. */
  project(folder: unknown): ProjectRec | null {
    const root = typeof folder === "string" ? this.root(folder) : null;
    if (!root || this.store.state.settings?.away?.includes(root)) return null;
    return this.store.state.projects.find((p) => p.path === root && !p.hidden) ?? this.guest(root);
  }

  private guest(root: string): ProjectRec {
    const name = root === fs.realpathSync(os.homedir()) ? "Home" : path.basename(root);
    const rec: ProjectRec = { id: uid("prj"), path: root, name, addedAt: Date.now(), guest: true };
    this.store.state.projects.push(rec);
    this.store.scheduleSave();
    return rec;
  }

  /** Where a chat without a project goes: OpenCode keeps those in his home folder too. */
  home(): ProjectRec {
    const home = fs.realpathSync(os.homedir());
    this.setAway(home, false);
    return this.store.state.projects.find((p) => p.path === home && !p.hidden) ?? this.guest(home);
  }

  /** He put this folder in the list himself. */
  welcome(project: ProjectRec): void {
    delete project.guest;
    this.setAway(project.path, false);
  }
  /** He took a folder off the list: its chats stay in OpenCode only. */
  setAway(folder: string, away: boolean): void {
    const now = this.store.state.settings?.away ?? [];
    if (now.includes(folder) !== away) this.store.set({ away: away ? [...now, folder] : now.filter((f) => f !== folder) });
  }

  /** Guests without a chat leave. */
  prune(): void {
    const used = new Set(this.store.state.sessions.map((s) => s.projectId));
    this.store.state.projects = this.store.state.projects.filter((p) => !p.guest || used.has(p.id));
    this.store.scheduleSave();
  }
}