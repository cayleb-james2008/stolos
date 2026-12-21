import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath } from "./util.ts";
import type { TurnRuntime } from "./engine-types.ts";

export const SHELL_WRITE_REASON = "Writes files inside the workspace; turn undo saves a snapshot first.";
export const SHELL_WRITE_UNSNAPSHOTTABLE_REASON = "This shell write cannot be snapshotted for undo.";

const SAFE_PRODUCERS = new Set([
  "printf", "echo", "cat", "ls", "pwd", "date", "head", "tail", "wc", "grep", "rg", "stat", "true", "false", ":",
]);
const FORBIDDEN_OUTSIDE_QUOTES = new Set([";", "|", "&", "<", "`", "$", "(", ")", "{", "}", "*", "?", "[", "]", "~"]);
const FORBIDDEN_IN_QUOTES = new Set([...FORBIDDEN_OUTSIDE_QUOTES, ">"]);

function safeArgWord(word: string): boolean {
  if (!word || word.startsWith("-") || word.startsWith("/") || word.startsWith("~")) return false;
  return !word.split("/").some((segment) => segment === "..");
}

function safeTarget(target: string): boolean {
  if (!target || target.length > 240) return false;
  if (target.startsWith("/") || target.startsWith("~") || target.startsWith("-")) return false;
  if (target.includes("\\") || /[\x00-\x1f\x7f]/.test(target)) return false;
  const segments = target.split("/");
  for (const segment of segments) {
    if (!segment || segment === "." || segment === "..") return false;
    if (segment === ".git" || segment === "node_modules") return false;
  }
  return true;
}

/**
 * Parse a deliberately small shell write shape: a safe producer command (no options, no outside
 * paths) followed only by `>`/`>>` redirections to plain relative paths inside the workspace.
 * Anything else returns null so the caller keeps the conservative one-way classification.
 */
export function parseShellWrite(command: string): { targets: string[] } | null {
  if (!command || command.length > 2048) return null;
  const words: string[] = [];
  const targets: string[] = [];
  let current = "";
  let has = false;
  let quote = "";
  let phase = 0; // 0 = command words, 1 = waiting for redirect target, 2 = after redirect target
  let i = 0;
  while (i < command.length) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) {
        quote = "";
        i++;
        continue;
      }
      if (ch.charCodeAt(0) < 32 || ch === "\x7f") return null;
      if (ch === "\\" && quote === '"') return null;
      if (FORBIDDEN_IN_QUOTES.has(ch)) return null;
      current += ch;
      has = true;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
      i++;
      continue;
    }
    if (ch === " ") {
      if (has) {
        if (phase === 0) {
          words.push(current);
          current = "";
          has = false;
        } else if (phase === 1) {
          targets.push(current);
          current = "";
          has = false;
          phase = 2;
        } else {
          return null;
        }
      }
      i++;
      continue;
    }
    if (ch === ">") {
      if (has) {
        if (phase === 0) {
          words.push(current);
          current = "";
          has = false;
        } else {
          return null;
        }
      }
      if (phase !== 0) return null;
      phase = 1;
      i++;
      if (i < command.length && command[i] === ">") i++;
      continue;
    }
    if (/[\x00-\x1f\x7f]/.test(ch)) return null;
    if (phase === 2) return null;
    if (FORBIDDEN_OUTSIDE_QUOTES.has(ch) || ch === "\\") return null;
    current += ch;
    has = true;
    i++;
  }
  if (quote) return null;
  if (has) {
    if (phase === 0) words.push(current);
    else if (phase === 1) {
      targets.push(current);
      phase = 2;
    } else {
      return null;
    }
  }
  if (!targets.length || !words.length) return null;
  if (!SAFE_PRODUCERS.has(words[0])) return null;
  for (let w = 1; w < words.length; w++) {
    if (!safeArgWord(words[w])) return null;
  }
  for (const target of targets) {
    if (!safeTarget(target)) return null;
  }
  return { targets };
}

/** True only when the turn undo baseline proves every target is inside and restorable. */
export function shellWriteSnapshotReady(projectPath: string, turn: TurnRuntime | null | undefined, targets: readonly string[]): boolean {
  const baseline = turn?.undoBaseline;
  if (!baseline || baseline.truncated || !projectPath) return false;
  let root: string;
  try {
    if (!fs.statSync(projectPath).isDirectory()) return false;
    root = fs.realpathSync(projectPath);
  } catch {
    return false;
  }
  if (baseline.root !== root) return false;
  for (const target of targets) {
    const abs = path.resolve(root, target);
    if (abs === root || !abs.startsWith(root + path.sep)) return false;
    if (isSecretWorkspacePath(root, abs)) return false;
    const segments = target.split("/");
    let cur = root;
    let missing = false;
    for (let i = 0; i < segments.length; i++) {
      cur = path.join(cur, segments[i]);
      if (missing) continue;
      try {
        const st = fs.lstatSync(cur);
        if (st.isSymbolicLink()) return false;
        if (i < segments.length - 1 && !st.isDirectory()) return false;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") {
          missing = true;
          continue;
        }
        return false;
      }
    }
    let current: fs.Stats | null = null;
    try {
      current = fs.lstatSync(abs);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") return false;
    }
    if (current) {
      if (current.isSymbolicLink() || !current.isFile() || current.nlink !== 1) return false;
      const entry = baseline.files.get(target);
      if (!entry || !entry.bytes || entry.reason) return false;
    } else {
      if (baseline.files.has(target)) return false;
      try {
        const parent = fs.lstatSync(path.dirname(abs));
        if (parent.isSymbolicLink() || !parent.isDirectory()) return false;
      } catch {
        return false;
      }
    }
  }
  return true;
}
