// Multi-app MCP server discovery: reads Stolos config, OpenCode, Claude Code, and Antigravity MCP configs
// (deduplicated by name; never reads secret files referenced via `{file:...}`).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Spec } from "./line.ts";

export type Found = { name: string; spec: Spec } | { name: string; why: string };

/** JSON with comments and trailing commas, as editor/CLI settings allow. */
export function parseJsonc(text: string): any {
  const plain = text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (part) => (part[0] === '"' ? part : " "));
  return JSON.parse(plain.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (part) => (part[0] === '"' ? part : "")));
}

const isRecord = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** Our own tools have this name, and a name is part of an address. */
const NAME = /^(?!stolos$)[A-Za-z0-9_-]{1,40}$/;

/** `{env:NAME}` in settings stands for an environment variable; `{file:...}` is intentionally refused. */
function filled(value: unknown): string {
  return String(value).replace(/\{(env|file):([^}]+)\}/g, (_, kind: string, name: string) => {
    if (kind === "file") throw new Error("It keeps a key in a file, and Stolos does not read that.");
    const found = process.env[name];
    if (found === undefined) throw new Error(name + " is not set where Stolos runs.");
    return found;
  });
}

const allFilled = (values: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(isRecord(values) ? values : {}).map(([key, value]) => [key, filled(value)]));

function readEntry(name: string, entry: Record<string, any>): Found {
  try {
    if (entry.type === "remote" || entry.url || entry.serverUrl) {
      const url = filled(entry.url ?? entry.serverUrl);
      if (!/^https?:\/\//.test(url)) throw new Error("Its address is not one Stolos can open.");
      return { name, spec: { url, headers: allFilled(entry.headers) } };
    }
    const rawCmd = Array.isArray(entry.command)
      ? entry.command
      : entry.command
        ? [entry.command, ...(Array.isArray(entry.args) ? entry.args : [])]
        : [];
    const command = rawCmd.filter(Boolean).map(filled);
    if (!command.length) throw new Error("It has no command.");
    return { name, spec: { command, env: allFilled(entry.environment ?? entry.env), ...(typeof entry.cwd === "string" ? { cwd: entry.cwd } : {}) } };
  } catch (err) {
    return { name, why: (err as Error).message };
  }
}

function mergeServersFromFile(file: string, keyPath: "opencode" | "mcpServers", target: Map<string, Record<string, any>>): void {
  let parsed: any;
  try {
    parsed = parseJsonc(fs.readFileSync(file, "utf8"));
  } catch {
    return;
  }
  let list: unknown;
  if (keyPath === "opencode") {
    const mcp = parsed?.mcp;
    list = isRecord(mcp) && isRecord(mcp.servers) && !mcp.servers.type ? mcp.servers : mcp;
  } else {
    list = parsed?.mcpServers;
  }
  if (!isRecord(list)) return;
  for (const [name, entry] of Object.entries(list)) {
    if (isRecord(entry) && NAME.test(name)) target.set(name, { ...target.get(name), ...entry });
  }
}

/**
 * Discover MCP servers across configured clients.
 * When `dir` is explicitly given (tests or custom OpenCode dir), reads strictly that OpenCode folder.
 * With default args, merges Antigravity -> Claude Code -> OpenCode -> Stolos `mcp.json` (later wins).
 */
export function foundServers(dir?: string, opts?: { home?: string; stolosDir?: string }): Found[] {
  const servers = new Map<string, Record<string, any>>();
  if (dir !== undefined) {
    for (const file of ["config.json", "opencode.json", "opencode.jsonc"]) {
      mergeServersFromFile(path.join(dir, file), "opencode", servers);
    }
  } else {
    const home = opts?.home ?? os.homedir();
    const xdg = process.env.XDG_CONFIG_HOME || path.join(home, ".config");
    // Lowest precedence first: Antigravity -> Claude Code -> OpenCode -> Stolos own mcp.json.
    mergeServersFromFile(path.join(home, ".gemini", "antigravity", "mcp_config.json"), "mcpServers", servers);
    mergeServersFromFile(path.join(home, ".claude.json"), "mcpServers", servers);
    const ocDir = path.join(xdg, "opencode");
    for (const file of ["config.json", "opencode.json", "opencode.jsonc"]) {
      mergeServersFromFile(path.join(ocDir, file), "opencode", servers);
    }
    const stolosDir = opts?.stolosDir ?? process.env.FLEET_IDE_DATA ?? path.join(home, ".local", "share", "fleet-ide");
    mergeServersFromFile(path.join(stolosDir, "mcp.json"), "mcpServers", servers);
  }
  return [...servers]
    .filter(([, entry]) => entry.enabled !== false && entry.disabled !== true)
    .map(([name, entry]) => readEntry(name, entry));
}
