// Which tool servers he has. He set them up once, in OpenCode; Stolos reads them there each time, so there is no second
// list to keep.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Spec } from "./line.ts";

export type Found = { name: string; spec: Spec } | { name: string; why: string };

/** JSON with comments and commas at the end, as the settings of editors allow. */
export function parseJsonc(text: string): any {
  const plain = text.replace(/"(?:[^"\\]|\\.)*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (part) => (part[0] === '"' ? part : " "));
  return JSON.parse(plain.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g, (part) => (part[0] === '"' ? part : "")));
}

const isRecord = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
/** Our own tools have this name, and a name is part of an address. */
const NAME = /^(?!stolos$)[A-Za-z0-9_-]{1,40}$/;

/** `{env:NAME}` in his settings stands for something in the environment. */
function filled(value: unknown): string {
  return String(value).replace(/\{(env|file):([^}]+)\}/g, (_, kind: string, name: string) => {
    if (kind === "file") throw new Error("It keeps a key in a file, and Stolos does not read that.");
    const found = process.env[name];
    if (found === undefined) throw new Error(name + " is not set where Stolos runs.");
    return found;
  });
}
const allFilled = (values: unknown): Record<string, string> => Object.fromEntries(Object.entries(isRecord(values) ? values : {}).map(([key, value]) => [key, filled(value)]));

function read(name: string, entry: Record<string, any>): Found {
  try {
    if (entry.type === "remote" || entry.url) {
      const url = filled(entry.url);
      if (!/^https?:\/\//.test(url)) throw new Error("Its address is not one Stolos can open.");
      return { name, spec: { url, headers: allFilled(entry.headers) } };
    }
    const command = [entry.command].flat().filter(Boolean).map(filled);
    if (!command.length) throw new Error("It has no command.");
    return { name, spec: { command, env: allFilled(entry.environment ?? entry.env), ...(typeof entry.cwd === "string" ? { cwd: entry.cwd } : {}) } };
  } catch (err) {
    return { name, why: (err as Error).message };
  }
}

/** The later file wins, as in OpenCode. */
export function foundServers(dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode")): Found[] {
  const servers = new Map<string, Record<string, any>>();
  for (const file of ["config.json", "opencode.json", "opencode.jsonc"]) {
    let mcp: unknown;
    try {
      mcp = parseJsonc(fs.readFileSync(path.join(dir, file), "utf8")).mcp;
    } catch {
      continue; // not there, or he is in the middle of changing it
    }
    // OpenCode 2 has them one level deeper.
    const list = isRecord(mcp) && isRecord(mcp.servers) && !mcp.servers.type ? mcp.servers : mcp;
    for (const [name, entry] of Object.entries(isRecord(list) ? list : {})) if (isRecord(entry) && NAME.test(name)) servers.set(name, { ...servers.get(name), ...entry });
  }
  return [...servers].filter(([, entry]) => entry.enabled !== false && entry.disabled !== true).map(([name, entry]) => read(name, entry));
}
