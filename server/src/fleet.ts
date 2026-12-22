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

export function fleetRepo(): string {
  return process.env.FLEET_IDE_FLEET_REPO || path.join(os.homedir(), "Work", "projects", "fleet");
}

/** Run one of Fleet's own scripts. Null when Fleet is not on this computer; it throws when the script fails. */
export function fleetScript(name: string, args: string[], opts: { input?: string; env?: Record<string, string>; timeoutMs?: number } = {}): Promise<string> | null {
  const file = path.join(fleetRepo(), "scripts", name);
  if (!fs.existsSync(file)) return null;
  return new Promise((resolve, reject) => {
    const child = execFile("python3", [file, ...args], { timeout: opts.timeoutMs ?? 10_000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024, env: { ...process.env, ...opts.env } }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr.trim() || err.message).split("\n").at(-1)!.slice(0, 300))) : resolve(stdout));
    child.stdin?.on("error", () => {}); // it may end without reading
    child.stdin?.end(opts.input ?? "");
  });
}
