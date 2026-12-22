import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseFrontmatter } from "./fleet.ts";
import type { CommandInfo } from "./types.ts";

/** His OpenCode commands: ~/.config/opencode/commands/NAME.md becomes /NAME. */
export const commandsRoot = (home = os.homedir()): string =>
  process.env.FLEET_IDE_COMMANDS || path.join(home, ".config", "opencode", "commands");

const bodyOf = (text: string): string => {
  if (!text.startsWith("---")) return text.trim();
  const end = text.indexOf("\n---", 3);
  if (end < 0) return text.trim();
  return text.slice(end + 4).replace(/^\r?\n/, "").trim();
};

function readCommand(file: string): { description: string; body: string } | null {
  try {
    if (!fs.statSync(file).isFile()) return null;
    const text = fs.readFileSync(file, "utf8");
    return { description: parseFrontmatter(text).description || "", body: bodyOf(text) };
  } catch {
    return null;
  }
}

export function listCommands(home = os.homedir()): CommandInfo[] {
  const root = commandsRoot(home);
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: CommandInfo[] = [];
  for (const e of entries) {
    if (!e.name.endsWith(".md")) continue;
    const name = e.name.slice(0, -3);
    if (!/^[\w-]+$/.test(name)) continue;
    const file = path.join(root, e.name);
    const cmd = readCommand(file);
    if (cmd) out.push({ name, description: cmd.description.slice(0, 240), path: file });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Where `/NAME` finds its file, or null when he has no such command. */
export function commandFile(name: string, home = os.homedir()): string | null {
  if (!/^[\w-]+$/.test(name)) return null;
  const file = path.join(commandsRoot(home), name + ".md");
  return readCommand(file) ? file : null;
}

/** `/NAME words`: the command file's text, with $ARGUMENTS replaced by his words. A skill of the same name wins. */
export function expandCommand(message: string, isSkill: (name: string) => boolean, home = os.homedir()): string {
  const match = /^\/([\w-]+)(?:\s+([\s\S]*))?$/.exec(message);
  if (!match) return message;
  const name = match[1]!;
  if (isSkill(name)) return message;
  const file = commandFile(name, home);
  const cmd = file && readCommand(file);
  if (!cmd) return message;
  const args = (match[2] ?? "").trim();
  const usesArgs = cmd.body.includes("$ARGUMENTS");
  let text = usesArgs ? cmd.body.replaceAll("$ARGUMENTS", () => args) : cmd.body;
  // As in OpenCode: a template with no $ARGUMENTS gets his words after a blank line.
  if (!usesArgs && args) text += "\n\n" + args;
  return text.trim();
}
