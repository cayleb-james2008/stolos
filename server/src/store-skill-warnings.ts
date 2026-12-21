import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "./util.ts";

function skillWarningsPath(dir: string): string {
  return path.join(dir, "skill-warnings.json");
}

export function loadSeenSkillLinks(dir: string): Set<string> {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(skillWarningsPath(dir), "utf8"));
    if (Array.isArray(raw)) return new Set(raw.filter((x): x is string => typeof x === "string"));
  } catch {
    // missing or unreadable file: start with no recorded links
  }
  return new Set();
}

export function saveSeenSkillLinks(dir: string, seen: Set<string>): void {
  try {
    ensurePrivateDir(dir);
    const target = skillWarningsPath(dir);
    const tmp = target + ".tmp";
    writePrivateFileSync(tmp, JSON.stringify([...seen].sort()));
    fs.renameSync(tmp, target);
    try {
      fs.chmodSync(target, 0o600);
    } catch {
      // best effort; the temp file was already private
    }
  } catch {
    // a failed write must not stop a turn; it may report the link again later
  }
}
