import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import type { SkillInfo } from "./types.ts";

export function parseFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!text.startsWith("---")) return out;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return out;
  const lines = text.slice(3, end).split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    // `>` and `|` put the value on the indented lines that follow.
    if (/^[>|][+-]?$/.test(v)) {
      const block: string[] = [];
      while (i + 1 < lines.length && /^(\s+\S|\s*$)/.test(lines[i + 1]!)) block.push(lines[++i]!.trim());
      v = block.filter(Boolean).join(" ");
    }
    if (k) out[k] = v;
  }
  return out;
}

/** Discover the shared Agent Skills (~/.agents/skills/<name>/SKILL.md), which fx also loads. */
export function listSkills(): SkillInfo[] {
  const roots = [process.env.FLEET_IDE_SKILLS || path.join(os.homedir(), ".agents", "skills")];
  const out: SkillInfo[] = [];
  const seen = new Set<string>();
  for (const root of roots) {
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const full = path.join(root, e.name);
      let real: string;
      try {
        real = fs.realpathSync(full);
      } catch {
        continue; // broken symlink
      }
      const skillFile = path.join(real, "SKILL.md");
      try {
        if (!fs.statSync(skillFile).isFile()) continue;
      } catch {
        continue;
      }
      let text = "";
      try {
        text = fs.readFileSync(skillFile, "utf8");
      } catch {
        continue;
      }
      const fm = parseFrontmatter(text);
      const name = fm.name || e.name;
      if (seen.has(name)) continue;
      seen.add(name);
      out.push({ name, description: (fm.description || "").slice(0, 240), path: skillFile });
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Where Fleet is installed: the folder its `fleet` command runs, or the one a test names. */
export function fleetDir(): string | null {
  if (process.env.FLEET_IDE_FLEET_REPO) return process.env.FLEET_IDE_FLEET_REPO;
  try {
    const command = fs.readFileSync(path.join(os.homedir(), ".local", "bin", "fleet"), "utf8");
    return /"([^"\n]+)[/\\]harness\.py"/.exec(command)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** Fleet's one hook program. Null when Fleet is not on this computer. */
export function fleetHook(): string | null {
  const dir = fleetDir();
  const file = dir && path.join(dir, "fleet", "hooks.py");
  return file && fs.existsSync(file) ? file : null;
}

// A slow hook never holds up what he typed.
const WAIT = 1500;

/** What Fleet would tell the chat: `prompt` for a message he typed, `cut` after its memory was lost. "" when it has nothing or fails. */
export function askFleet(hook: string, event: "prompt" | "cut", payload: Record<string, unknown>, vault: string | null): Promise<string> {
  return new Promise((resolve) => {
    let late: NodeJS.Timeout | null = null;
    const done = (say: string) => {
      if (late) clearTimeout(late);
      resolve(say);
    };
    const env = vault ? { ...process.env, FLEET_VAULT: vault } : process.env;
    const child = execFile("python3", ["-I", hook, event, "--format", "opencode"], { env, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      try {
        done(err ? "" : String(JSON.parse(stdout).say ?? ""));
      } catch {
        done("");
      }
    });
    // Not execFile's own timeout: that still waits for whatever the hook started to let go of its output.
    late = setTimeout(() => (child.kill("SIGKILL"), done("")), WAIT);
    child.stdin?.on("error", () => {}); // it may end without reading
    child.stdin?.end(JSON.stringify(payload));
  });
}
