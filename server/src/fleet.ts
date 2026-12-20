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

export const LESSON_TIMEOUT_MS = 15_000;
export const LESSON_KILL_GRACE_MS = 100;
export const LESSON_MAX_OUTPUT_BYTES = 1024 * 1024;
const LESSON_OUTPUT_TEXT = 500;
const LESSON_HARD_CLOSE_MS = 250;

export type LessonOptions = { timeoutMs?: number; killGraceMs?: number; maxOutputBytes?: number };

/** Record a lesson through the Fleet harness (fleet lessons add) so retro writes into the same ranked list every session reads. */
export function addLesson(note: string, opts: LessonOptions = {}): Promise<{ ok: boolean; output: string }> {
  const text = note.trim().slice(0, 600);
  if (!text) return Promise.resolve({ ok: false, output: "empty lesson" });
  const repo = fleetRepo();
  const script = path.join(repo, "scripts", "lessons.py");
  const args: string[] = fs.existsSync(script) ? [script, "add", text] : [path.join(repo, "harness.py"), "lessons", "add", text];
  const timeoutMs = Math.max(1, opts.timeoutMs ?? LESSON_TIMEOUT_MS);
  const killGraceMs = Math.max(0, opts.killGraceMs ?? LESSON_KILL_GRACE_MS);
  const maxOutputBytes = Math.max(1, opts.maxOutputBytes ?? LESSON_MAX_OUTPUT_BYTES);
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn("python3", args, { cwd: repo, env: { ...process.env }, stdio: ["ignore", "pipe", "pipe"] });
    } catch (err) {
      resolve({ ok: false, output: String((err as Error)?.message || err).slice(0, LESSON_OUTPUT_TEXT) });
      return;
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    let overflow = false;
    let timedOut = false;
    let terminating = false;
    let settled = false;
    let timeoutTimer: NodeJS.Timeout | null = null;
    let killTimer: NodeJS.Timeout | null = null;
    let hardTimer: NodeJS.Timeout | null = null;

    const clearTimers = () => {
      if (timeoutTimer) clearTimeout(timeoutTimer);
      if (killTimer) clearTimeout(killTimer);
      if (hardTimer) clearTimeout(hardTimer);
      timeoutTimer = null;
      killTimer = null;
      hardTimer = null;
    };
    const failureOutput = () =>
      timedOut
        ? `lesson helper timed out after ${timeoutMs}ms`
        : `lesson helper output exceeded ${maxOutputBytes} bytes`;
    const finish = (result: { ok: boolean; output: string }) => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve({ ok: result.ok, output: result.output.slice(0, LESSON_OUTPUT_TEXT) });
    };
    const terminate = (reason: "timeout" | "overflow") => {
      if (reason === "timeout") timedOut = true;
      else overflow = true;
      if (terminating || settled) return;
      terminating = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // process already gone
      }
      killTimer = setTimeout(() => {
        killTimer = null;
        try {
          child.kill("SIGKILL");
        } catch {
          // process already gone
        }
        // Safety net if a close event never arrives after SIGKILL.
        hardTimer = setTimeout(() => {
          hardTimer = null;
          finish({ ok: false, output: failureOutput() });
        }, LESSON_HARD_CLOSE_MS);
      }, killGraceMs);
    };
    const capture = (chunk: Buffer | string) => {
      if (settled || overflow || timedOut) return;
      const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
      bytes += buf.length;
      if (bytes > maxOutputBytes) {
        chunks.length = 0;
        terminate("overflow");
        return;
      }
      chunks.push(buf);
    };

    timeoutTimer = setTimeout(() => terminate("timeout"), timeoutMs);
    child.stdout?.on("data", capture);
    child.stderr?.on("data", capture);
    child.on("error", (e: Error) => finish({ ok: false, output: String(e).slice(0, 300) }));
    child.on("close", (code: number | null) => {
      if (timedOut || overflow) {
        finish({ ok: false, output: failureOutput() });
        return;
      }
      const out = Buffer.concat(chunks).toString("utf8").trim();
      finish({ ok: code === 0, output: out.slice(0, LESSON_OUTPUT_TEXT) || "exit " + code });
    });
  });
}
