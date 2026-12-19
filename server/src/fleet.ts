import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import type { SkillInfo } from "./types.ts";

function parseFrontmatter(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!text.startsWith("---")) return out;
  const end = text.indexOf("\n---", 3);
  if (end < 0) return out;
  for (const line of text.slice(3, end).split("\n")) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const k = line.slice(0, idx).trim();
    let v = line.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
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

/** Record a lesson through the Fleet harness (fleet lessons add) so retro writes into the same ranked list every session reads. */
export function addLesson(note: string): Promise<{ ok: boolean; output: string }> {
  const text = note.trim().slice(0, 600);
  if (!text) return Promise.resolve({ ok: false, output: "empty lesson" });
  const script = path.join(fleetRepo(), "scripts", "lessons.py");
  const args: string[] = fs.existsSync(script) ? [script, "add", text] : [path.join(fleetRepo(), "harness.py"), "lessons", "add", text];
  return new Promise((resolve) => {
    const child = spawn("python3", args, { cwd: fleetRepo(), env: { ...process.env }, timeout: 15000 });
    let out = "";
    child.stdout?.on("data", (d: Buffer) => (out += d.toString()));
    child.stderr?.on("data", (d: Buffer) => (out += d.toString()));
    child.on("error", (e: Error) => resolve({ ok: false, output: String(e).slice(0, 300) }));
    child.on("close", (code: number | null) => resolve({ ok: code === 0, output: out.trim().slice(0, 500) || "exit " + code }));
  });
}
