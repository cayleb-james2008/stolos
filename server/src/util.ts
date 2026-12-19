import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function uid(prefix: string): string {
  return prefix + "_" + crypto.randomBytes(6).toString("hex");
}

export function sha256(data: string | Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

export function expandHome(p: string): string {
  if (p === "~") return os.homedir();
  if (p.startsWith("~/")) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Resolve a user-supplied path and make sure it stays inside root. Returns null if it escapes. */
export function resolveWithin(root: string, candidate: string): string | null {
  try {
    const realRoot = fs.realpathSync(root);
    const abs = path.resolve(realRoot, candidate);
    const real = fs.existsSync(abs) ? fs.realpathSync(abs) : abs;
    if (real === realRoot) return real;
    if (!real.startsWith(realRoot + path.sep)) return null;
    return real;
  } catch {
    return null;
  }
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function oneLine(text: string, max = 240): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function safeJsonParse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}
