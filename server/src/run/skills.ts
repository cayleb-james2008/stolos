import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { shownFolders } from "../box-home.ts";
import { commandsRoot } from "../commands.ts";
import { fleetRepo, fleetScript } from "../fleet.ts";
import { isTrivialPrompt } from "../memory-index.ts";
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

// Fleet's skill router names the skills that fit a request. Longer than this and the message goes without its note.
const ROUTER_MS = 500;

/** Ask Fleet to check stale skill sources in the background, without holding up the note. */
function refreshSkills(input: string): void {
  const file = path.join(fleetRepo(), "scripts", "skill_router.py");
  if (!fs.existsSync(file)) return;
  const env = { ...process.env };
  delete env.HARNESS_SKILL_REFRESH;
  try {
    const child = spawn("python3", [file, "--format", "claude"], { detached: true, stdio: ["pipe", "ignore", "ignore"], env });
    child.on("error", () => {});
    child.stdin?.on("error", () => {});
    child.stdin?.end(input);
    child.unref();
  } catch {
    // a refresh must never break a message
  }
}

/** Fleet's note on the skills that fit this message, cut down to what the box shows and to folders without keys. */
export async function autoSkillNote(o: { prompt: string; sessionId: string; project: string; boxed: boolean; reads: string[] }): Promise<string> {
  if (!o.prompt.trim() || isTrivialPrompt(o.prompt)) return "";
  const input = JSON.stringify({ prompt: o.prompt, cwd: o.project, session_id: o.sessionId });
  // Refresh waits up to 3 seconds inside the router; keep that wait out of the note so the note lands.
  const run = fleetScript("skill_router.py", ["--format", "claude"], {
    input,
    timeoutMs: ROUTER_MS,
    env: { HARNESS_SKILL_REFRESH: "0" },
  });
  if (!run) return "";
  let text = "";
  try {
    const context = JSON.parse(await run).hookSpecificOutput?.additionalContext;
    if (typeof context === "string") text = context;
  } catch {
    return "";
  }
  if (!text) return "";
  const note = visibleNote(text, o);
  if (note) refreshSkills(input);
  return note;
}

/** Drops each skill file the box cannot show, or whose folder holds a key; the rest of the note stays. */
export function visibleNote(text: string, o: { project: string; boxed: boolean; reads: string[] }): string {
  const home = os.homedir();
  // Lane 0 mounted ~/.skill-library read-only in box-view.ts TOOLS, so library:* skills stay visible.
  const shown = o.boxed
    ? [...shownFolders(o.project, o.reads), path.join(home, ".agents"), path.join(home, ".skill-library"), ...skillAccess(o.project).mounts.map((m) => m.to)]
    : null;
  const keep = (entry: string): boolean => {
    const file = entry.replace(/\s+\(read directly\)$/, "").replace(/^~(?=\/)/, home);
    try {
      const real = fs.realpathSync(file);
      if (!fs.statSync(real).isFile()) return false;
      if (shown && !inside(real, o.project) && !shown.some((dir) => inside(real, dir))) return false;
      return !holdsSecrets(path.dirname(real));
    } catch {
      return false;
    }
  };
  const lines: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("- ") || !line.includes("SKILL.md")) {
      lines.push(line);
      continue;
    }
    const at = line.indexOf(": ");
    if (at < 0) {
      lines.push(line);
      continue;
    }
    const kept = line.slice(at + 2).split(", ").filter(keep);
    if (kept.length) lines.push(line.slice(0, at + 2) + kept.join(", "));
  }
  return lines.some((line) => line.startsWith("- ")) ? lines.join("\n").trim() : "";
}

/** He types `/name` for a skill; fx's own form is `$name`. Anything that is not a skill stays as typed. */
export const asSkills = (message: string, names: { has(name: string): boolean }): string =>
  message.replace(/(^|\s)\/([\w-]+)(?=$|\s|[,.:;!?](?:\s|$))/g, (whole, before: string, name: string) => (names.has(name) ? before + "$" + name : whole));
