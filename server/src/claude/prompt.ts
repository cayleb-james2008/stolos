// What Claude is told besides Claude Code's own instructions.
import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, resolveWithin } from "../util.ts";

/** The instructions of a run in the names Claude Code gives to Stolos' tools. */
export const forClaude = (text: string): string =>
  text.replace(/^Run these with toolbox.*$/m, "Call them by these exact names:").replaceAll("mcp_stolos_", "mcp__stolos__");

const RULES_MAX = 40_000;

function read(project: string, name: string): string {
  // A link may not lead the reading out of the project.
  const file = resolveWithin(project, name);
  if (!file || isSecretWorkspacePath(project, file)) return "";
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

/** The project's own rules. Claude Code would find them by itself, but only together with the project's settings, and
 *  those can hold commands that run at once. */
export function projectRules(project: string): string {
  const agents = read(project, "AGENTS.md");
  const claude = read(project, "CLAUDE.md");
  // Often one only points at the other.
  const own = [agents, claude === agents || /^@(\.\/)?AGENTS\.md$/.test(claude) ? "" : claude].filter(Boolean).join("\n\n");
  if (!own) return "";
  return "This project's own rules, from " + path.join(project, agents ? "AGENTS.md" : "CLAUDE.md") + ":\n" + own.slice(0, RULES_MAX);
}
