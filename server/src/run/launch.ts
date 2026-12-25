import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { rulesFile } from "../memory.ts";
import { resolveVaultPath } from "../vault-path.ts";
import type { BoxSpec } from "../box.ts";
import type { SessionRec } from "../types.ts";
import { INSIDE_PORT } from "./listener.ts";
import type { SkillAccess } from "./skills.ts";
import type { Shared } from "./shared.ts";
import { KEY_IDS } from "../model-catalog.ts";
import { FxEngine, type Unboxed } from "./engine.ts";

/** What a run's engine is started with, whichever of the two it is. */
export type EngineSetup = {
  rec: SessionRec;
  project: string;
  boxed: boolean;
  permission: "full-access" | "ask";
  skills: SkillAccess;
  /** The instructions, his notes and the project. */
  prompt: string;
  /** The tool servers this run was offered, by name. */
  servers: string[];
  /** What this one process shows at the door. */
  token: string;
  on: { update: (update: any) => void; permission: (params: any) => Promise<any>; exit: () => void };
};

/** His own Claude Code does the work of a run on a Claude model; fx that of every other. */
export const engineOf = (rec: SessionRec): "fx" | "claude" => (rec.connection === "claude" ? "claude" : "fx");

/** A model service other than ChatGPT: the run then needs no ChatGPT sign-in at all. */
export const otherService = (rec: SessionRec): boolean => Boolean(rec.connection && rec.connection !== "chatgpt" && rec.model);

/** The connected service a run's model calls go to; none for a ChatGPT run. */
export const serviceOf = (rec: SessionRec): string | undefined => rec.connection ?? KEY_IDS.find((s) => rec.provider?.startsWith(s));

/** The run's own files for fx: outside everything the box can write. */
const folderOf = (shared: Shared, sessionId: string): string => {
  const dir = path.join(shared.store.dir, "runs", sessionId);
  ensurePrivateDir(dir);
  return dir;
};

export const controlOf = (shared: Shared, sessionId: string): string => path.join(shared.store.dir, "c", sessionId.slice(-12) + ".sock");

/** The box of a run, for fx and for checks. He may read his other projects and his notes from it. */
export function boxOf(shared: Shared, rec: SessionRec, project: string): BoxSpec {
  const tmp = path.join(shared.store.dir, "tmp", rec.id);
  ensurePrivateDir(tmp);
  const others = shared.store.listProjects().filter((p) => p.id !== rec.projectId).map((p) => p.path);
  const box: BoxSpec = { project, tmp, reads: [...others, resolveVaultPath(shared.store.getVaultPath()).path] };
  if (!rec.practice) return box;
  // Practice sends nothing anywhere, cannot look up the answer, leaves no session behind and gives way to him.
  return { ...box, offline: true, hide: rec.practice.hide, ownSessions: true, low: true };
}

/** What Stolos tells fx through its settings. Keys are never in it. */
async function settings(shared: Shared, rec: SessionRec, skills: SkillAccess, servers: string[]): Promise<Record<string, any> | null> {
  if (!shared.connections) return null;
  const json = (await shared.connections.fxSettings()).json as Record<string, any>;
  if (skills.authorities.length) json.skill_symlink_authorities = skills.authorities;
  // Stolos's own tools ask him themselves, in his words, and so do his tool servers.
  json.permission = { "mcp_stolos_*": "allow", ...Object.fromEntries(servers.map((name) => ["mcp_" + name + "_*", "allow"])) };
  if (otherService(rec)) {
    // fx starts on his chosen model, so not even a first request can go to another one.
    const target = shared.connections.fxModel(rec.connection!, rec.model!);
    json.provider = target.provider;
    json.models = { ...json.models, [target.provider]: target.model };
    delete json.models.codex;
  }
  return json;
}

/** The box fx itself runs in: it can also reach the listener and fx's own folder. */
export async function engineBox(shared: Shared, rec: SessionRec, project: string, token: string, skills: SkillAccess, servers: string[] = []): Promise<BoxSpec> {
  const port = await shared.listener.ready();
  const fx = path.join(os.homedir(), ".fx");
  const extraReadOnly = [{ from: shared.profiles, to: path.join(fx, "agents") }, ...skills.mounts];
  // Wherever fx is kept, the box has to see it.
  if (path.isAbsolute(shared.fxPath) && !shared.fxPath.startsWith(path.join(os.homedir(), ".local", "bin"))) extraReadOnly.push({ from: shared.fxPath, to: shared.fxPath });
  const rules = rulesFile();
  if (rules) extraReadOnly.push({ from: rules, to: path.join(fx, "AGENTS.md") });
  const json = await settings(shared, rec, skills, servers);
  if (json) {
    const file = path.join(folderOf(shared, rec.id), "settings.json");
    writePrivateFileSync(file, JSON.stringify(json));
    extraReadOnly.push({ from: file, to: path.join(fx, "settings.json") });
  }
  // A run on another service has no business reading his ChatGPT sign-in.
  const auth = path.join(fx, "chatgpt-auth.json");
  if (otherService(rec) && fs.existsSync(auth)) extraReadOnly.push({ from: "/dev/null", to: auth });
  ensurePrivateDir(path.join(shared.store.dir, "c"));
  return { ...boxOf(shared, rec, project), engine: true, hostPort: { inside: INSIDE_PORT, outside: port }, control: controlOf(shared, rec.id), env: { STOLOS_RUN_TOKEN: token }, extraReadOnly };
}

export async function fxEngine(shared: Shared, setup: EngineSetup): Promise<FxEngine> {
  const { rec, project, boxed, token, skills, on, servers } = setup;
  const port = await shared.listener.ready();
  const url = `http://127.0.0.1:${boxed ? INSIDE_PORT : port}/door/${rec.id}`;
  const headers = [{ name: "Authorization", value: "Bearer " + token }];
  const door = { type: "http", name: "stolos", url, headers };
  const more = servers.map((name) => ({ type: "http", name, url: url + "/" + name, headers, _meta: { fx: { alwaysLoaded: false } } }));
  return new FxEngine({
    fxPath: shared.fxPath,
    runId: rec.id,
    box: boxed ? await engineBox(shared, rec, project, token, skills, servers) : null,
    unboxed: boxed ? undefined : await ownSettings(shared, rec, token, skills, servers),
    permission: setup.permission,
    model: rec.connection && rec.model ? shared.connections?.fxModel(rec.connection, rec.model) : undefined,
    cwd: project,
    logFile: shared.store.fxLogPath(rec.id),
    systemPrompt: [{ type: "text", text: setup.prompt }],
    mcpServers: [door, ...more],
    onUpdate: on.update,
    onPermission: on.permission,
    onExit: on.exit,
  });
}

/** "Whole computer" on a connected service: fx runs on his computer as it is, except that this one
 *  process sees Stolos' settings in place of ~/.fx/settings.json. His own file is never touched. */
export async function ownSettings(shared: Shared, rec: SessionRec, token: string, skills: SkillAccess, servers: string[] = []): Promise<Unboxed | undefined> {
  if (!otherService(rec)) return undefined;
  const json = await settings(shared, rec, skills, servers);
  if (!json) return undefined;
  const port = await shared.listener.ready();
  const from = path.join(folderOf(shared, rec.id), "settings.json");
  writePrivateFileSync(from, JSON.stringify(json).replaceAll("127.0.0.1:" + INSIDE_PORT, "127.0.0.1:" + port));
  const to = path.join(os.homedir(), ".fx", "settings.json");
  // Something to lay it over must exist.
  if (!fs.existsSync(to)) writePrivateFileSync(to, "{}\n");
  return { from, to, env: { STOLOS_RUN_TOKEN: token } };
}
