import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { commandsRoot } from "../commands.ts";
import { loadCatalog, refPath } from "../picker-hints.ts";
import { isSecretFile } from "../secret-files.ts";

// fx 0.0.21 reads skills only from ~/.fx/skills, ~/.agents/skills, <project>/.fx/skills and <project>/.agents/skills.
const USER_ROOTS = [".fx/skills", ".agents/skills"];
const PROJECT_ROOTS = [".fx/skills", ".agents/skills"];
// Earlier versions also read these. fx no longer loads them, so they are not counted; the picker still offers them.
const OLD_USER_ROOTS = [".config/opencode/skills", ".codex/skills", ".claude/skills", ".claw/skills"];
const OLD_PROJECT_ROOTS = ["skills", ".opencode/skills", ".codex/skills", ".claude/skills", ".claw/skills"];

export type SkillAccess = {
  /** The skills fx can load by name, and where each one is. */
  names: Map<string, string>;
  /** Skills found in old folders fx no longer reads. The picker still offers their text and path. */
  legacy: Map<string, string>;
  /** Read-only mounts the box needs to show his skills and what their links point at. */
  mounts: { from: string; to: string }[];
  /** Folders outside home that links point into; fx refuses them unless its settings list them. */
  authorities: string[];
};

const inside = (file: string, root: string) => file === root || file.startsWith(root + path.sep);

function holdsSecrets(dir: string, depth = 0): boolean {
  try {
    return fs.readdirSync(dir, { withFileTypes: true }).some((e) =>
      e.isDirectory() ? depth < 4 && holdsSecrets(path.join(dir, e.name), depth + 1) : isSecretFile(e.name),
    );
  } catch {
    return true;
  }
}

export function skillAccess(project: string, home = os.homedir()): SkillAccess {
  const names = new Map<string, string>();
  const legacy = new Map<string, string>();
  const mounts = new Map<string, string>();
  const authorities = new Set<string>();
  const scan = (roots: string[], into: Map<string, string>, skip?: Map<string, string>) => {
    for (const root of roots) {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(root, { withFileTypes: true });
      } catch {
        continue;
      }
      // The box already shows ~/.agents and the project.
      const shown = inside(root, project) || inside(root, path.join(home, ".agents"));
      if (!shown) mounts.set(root, root);
      for (const entry of entries) {
        const link = path.join(root, entry.name);
        if (!fs.existsSync(path.join(link, "SKILL.md"))) continue;
        let real = link;
        if (entry.isSymbolicLink()) {
          let target: string;
          try {
            target = fs.realpathSync(link);
          } catch {
            continue;
          }
          real = target;
          if (!inside(target, home)) authorities.add(path.dirname(target));
          else if (!inside(target, project)) {
            // A skill folder that holds a key is left out rather than shown.
            if (holdsSecrets(target)) continue;
            // Mounted where it really is: a link cannot be mounted on.
            mounts.set(target, target);
          }
        }
        if (into.has(entry.name) || skip?.has(entry.name)) continue;
        into.set(entry.name, real);
      }
    }
  };
  scan([...USER_ROOTS.map((r) => path.join(home, r)), ...PROJECT_ROOTS.map((r) => path.join(project, r))], names);
  scan([...OLD_USER_ROOTS.map((r) => path.join(home, r)), ...OLD_PROJECT_ROOTS.map((r) => path.join(project, r))], legacy, names);
  // His commands are readable in the box too, so an order that stays can be read again.
  const commands = commandsRoot(home);
  if (fs.existsSync(commands) && !inside(commands, project) && !inside(commands, path.join(home, ".agents")) && !holdsSecrets(commands)) mounts.set(commands, commands);
  return { names, legacy, mounts: [...mounts].map(([to, from]) => ({ from, to })), authorities: [...authorities].slice(0, 32) };
}

/** Symlink-resolved skills across all 5 Fleet skills.json roots (fleet, openro, shared, vendor, library). */
export function catalogSkillDirs(vault: string | null, home = os.homedir()): Map<string, string> {
  const out = new Map<string, string>();
  const catalog = loadCatalog(vault);
  if (!catalog) return out;
  const walk = (dir: string, depth = 0) => {
    if (depth > 4) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      let real: string;
      try { real = fs.realpathSync(path.join(dir, e.name)); } catch { continue; }
      let st: fs.Stats;
      try { st = fs.statSync(real); } catch { continue; }
      if (!st.isDirectory()) continue;
      const skillMd = path.join(real, "SKILL.md");
      if (fs.existsSync(skillMd) && !holdsSecrets(real)) {
        if (!out.has(e.name)) out.set(e.name, real);
      } else if (depth < 4) {
        walk(real, depth + 1);
      }
    }
  };
  for (const raw of Object.values(catalog.roots ?? {})) walk(raw.replace(/^~(?=\/)/, home));
  for (const cat of catalog.categories ?? []) {
    for (const ref of cat.read ?? []) {
      const slug = ref.split(":").pop()!.split("/").pop()!;
      if (out.has(slug)) continue;
      const file = refPath(catalog, ref);
      if (file && fs.existsSync(file) && !holdsSecrets(path.dirname(file))) out.set(slug, file);
    }
  }
  return out;
}

/** He types `/name` for a skill; fx's own form is `$name`. Anything that is not a skill stays as typed. */
export const asSkills = (message: string, names: { has(name: string): boolean }): string =>
  message.replace(/(^|\s)\/([\w-]+)(?=$|\s|[,.:;!?](?:\s|$))/g, (whole, before: string, name: string) => (names.has(name) ? before + "$" + name : whole));
