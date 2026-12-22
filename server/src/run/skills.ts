import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isSecretFile } from "../secret-files.ts";

// His skills, as fx would find them in a terminal. Where fx looks: fx.sh/docs/capabilities/skills.
const USER_ROOTS = [".config/opencode/skills", ".codex/skills", ".claude/skills", ".agents/skills", ".claw/skills"];
const PROJECT_ROOTS = [".fx/skills", "skills", ".opencode/skills", ".codex/skills", ".claude/skills", ".agents/skills", ".claw/skills"];

export type SkillAccess = {
  /** The skills the agent can load, and where each one is. */
  names: Map<string, string>;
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
  const mounts = new Map<string, string>();
  const authorities = new Set<string>();
  const roots = [...USER_ROOTS.map((r) => path.join(home, r)), ...PROJECT_ROOTS.map((r) => path.join(project, r))];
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
        const target = (real = fs.realpathSync(link));
        if (!inside(target, home)) authorities.add(path.dirname(target));
        else if (!inside(target, project)) {
          // A skill folder that holds a key is left out rather than shown.
          if (holdsSecrets(target)) continue;
          // Mounted where it really is: a link cannot be mounted on.
          mounts.set(target, target);
        }
      }
      if (!names.has(entry.name)) names.set(entry.name, real);
    }
  }
  return { names, mounts: [...mounts].map(([to, from]) => ({ from, to })), authorities: [...authorities].slice(0, 32) };
}

/** He types `/name` for a skill; fx's own form is `$name`. Anything that is not a skill stays as typed. */
export const asSkills = (message: string, names: { has(name: string): boolean }): string =>
  message.replace(/(^|\s)\/([\w-]+)(?=$|\s|[,.:;!?](?:\s|$))/g, (whole, before: string, name: string) => (names.has(name) ? before + "$" + name : whole));
