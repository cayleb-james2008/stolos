import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveAdapter } from "../acp/adapters.ts";
import { AcpEngine } from "../acp/engine.ts";
import type { BoxSpec } from "../box.ts";
import { engineForConnection } from "../connections.ts";
import { rulesFile } from "../memory.ts";
import { KEY_IDS } from "../model-catalog.ts";
import type { EngineKind, SessionRec } from "../types.ts";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { resolveVaultPath } from "../vault-path.ts";
import { FxEngine, type Engine, type Unboxed } from "./engine.ts";
import { helperModels } from "./helper-models.ts";
import { INSIDE_PORT } from "./listener.ts";
import { writeProfiles } from "./prompt.ts";
import type { Shared } from "./shared.ts";
import type { SkillAccess } from "./skills.ts";

/** What a run's engine is started with, whichever ACP/CLI backend it uses. */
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

/** Resolve which engine backend serves a run: explicit `rec.engine` wins, else derived from `rec.connection`. */
export const engineOf = (rec: SessionRec): EngineKind => rec.engine ?? engineForConnection(rec.connection);

/** A model service other than ChatGPT: the run then needs no ChatGPT sign-in at all. */
export const otherService = (rec: SessionRec): boolean => Boolean(rec.connection && rec.connection !== "chatgpt" && rec.model);

const ALL_SERVICES = new Set<string>(["claude", "chatgpt", "opencode", "google", "codex", "pi", "gemini", ...KEY_IDS]);

/** The connected service a run's model calls go to; none for a default ChatGPT run. */
export const serviceOf = (rec: SessionRec): string | undefined => {
  if (rec.connection) return rec.connection;
  if (rec.provider && ALL_SERVICES.has(rec.provider)) return rec.provider;
  return KEY_IDS.find((s) => rec.provider?.startsWith(s));
};

/** The run's own private files: outside everything the box can write. */
const folderOf = (shared: Shared, sessionId: string): string => {
  const dir = path.join(shared.store.dir, "runs", sessionId);
  ensurePrivateDir(dir);
  return dir;
};

export const controlOf = (shared: Shared, sessionId: string): string => path.join(shared.store.dir, "c", sessionId.slice(-12) + ".sock");

/** The box of a run, for engines and for checks. He may read his other projects and his notes from it. */
export function boxOf(shared: Shared, rec: SessionRec, project: string): BoxSpec {
  const tmp = path.join(shared.store.dir, "tmp", rec.id);
  ensurePrivateDir(tmp);
  const others = shared.store.listProjects().filter((p) => p.id !== rec.projectId).map((p) => p.path);
  const box: BoxSpec = { project, tmp, reads: [...others, resolveVaultPath(shared.store.getVaultPath()).path] };
  if (!rec.practice) return box;
  return { ...box, offline: true, hide: rec.practice.hide, ownSessions: true, low: true };
}

/** What Stolos tells fx through its settings. Keys are never in it. */
async function settings(shared: Shared, rec: SessionRec, skills: SkillAccess, servers: string[]): Promise<Record<string, any> | null> {
  if (!shared.connections) return null;
  const json = (await shared.connections.fxSettings()).json as Record<string, any>;
  if (skills.authorities.length) json.skill_symlink_authorities = skills.authorities;
  json.permission = { "mcp_stolos_*": "allow", ...Object.fromEntries(servers.map((name) => ["mcp_" + name + "_*", "allow"])) };
  if (otherService(rec)) {
    const target = shared.connections.fxModel(rec.connection!, rec.model!);
    json.provider = target.provider;
    json.models = { ...json.models, [target.provider]: target.model };
    if (target.provider !== "codex") delete json.models.codex;
  }
  return json;
}

/** The box fx itself runs in: it can also reach the listener and fx's own folder. */
export async function engineBox(shared: Shared, rec: SessionRec, project: string, token: string, skills: SkillAccess, servers: string[] = []): Promise<BoxSpec> {
  const port = await shared.listener.ready();
  const fx = path.join(os.homedir(), ".fx");
  const extraReadOnly = [...skills.mounts];
  if (path.isAbsolute(shared.fxPath) && !shared.fxPath.startsWith(path.join(os.homedir(), ".local", "bin"))) extraReadOnly.push({ from: shared.fxPath, to: shared.fxPath });
  const rules = rulesFile();
  if (rules) extraReadOnly.push({ from: rules, to: path.join(fx, "AGENTS.md") });
  const json = await settings(shared, rec, skills, servers);
  if (json) {
    const file = path.join(folderOf(shared, rec.id), "settings.json");
    writePrivateFileSync(file, JSON.stringify(json));
    extraReadOnly.push({ from: file, to: path.join(fx, "settings.json") });
  }
  // The helper roles, with their models from the service this chat runs on.
  const service = serviceOf(rec) ?? "chatgpt";
  const chat = rec.model || json?.models?.codex;
  // Naming a helper's model must never stop a run: without the list, the helpers take the chat's.
  const known = chat ? await Promise.resolve().then(() => shared.connections!.catalog(service)).catch(() => []) : [];
  const models = helperModels(service, chat ?? "", known);
  extraReadOnly.push({ from: writeProfiles(shared.store.dir, service, models), to: path.join(fx, "agents") });
  const auth = path.join(fx, "chatgpt-auth.json");
  if (otherService(rec) && fs.existsSync(auth)) extraReadOnly.push({ from: "/dev/null", to: auth });
  ensurePrivateDir(path.join(shared.store.dir, "c"));
  return { ...boxOf(shared, rec, project), engine: true, hostPort: { inside: INSIDE_PORT, outside: port }, control: controlOf(shared, rec.id), env: { STOLOS_RUN_TOKEN: token }, extraReadOnly };
}

/** Launch a non-fx ACP engine (opencode, codex, pi, gemini, or claude-agent-acp) inside Stolos's sealed box. */
export async function acpEngine(shared: Shared, setup: EngineSetup, kind: EngineKind): Promise<AcpEngine> {
  const { rec, project, boxed, token, skills, on, servers } = setup;
  const adapter = resolveAdapter(kind, { fxPath: shared.fxPath, permission: setup.permission });
  if (!adapter) throw new Error(`The ${kind} engine is not installed on PATH.`);
  const port = await shared.listener.ready();
  const runDir = folderOf(shared, rec.id);
  const url = `http://127.0.0.1:${boxed ? INSIDE_PORT : port}/door/${rec.id}`;
  const headers = [{ name: "Authorization", value: "Bearer " + token }];
  const door = { type: "http", name: "stolos", url, headers };
  const more = servers.map((name) => ({ type: "http", name, url: url + "/" + name, headers }));
  ensurePrivateDir(path.join(shared.store.dir, "c"));

  const env: Record<string, string> = { STOLOS_RUN_TOKEN: token, ...(adapter.env ?? {}) };
  const box: BoxSpec | null = boxed
    ? {
        ...boxOf(shared, rec, project),
        acp: { engine: kind, runDir, extraReadOnly: skills.mounts },
        hostPort: { inside: INSIDE_PORT, outside: port },
        control: controlOf(shared, rec.id),
        env,
        extraReadOnly: skills.mounts,
      }
    : null;

  return new AcpEngine({
    engine: kind,
    command: adapter.command,
    args: adapter.baseArgs,
    cwd: project,
    runId: rec.id,
    box,
    env,
    logFile: shared.store.fxLogPath(rec.id),
    systemPrompt: [{ type: "text", text: setup.prompt }],
    mcpServers: adapter.supportsHttpMcp ? [door, ...more] : [],
    initialModel: rec.model,
    initialEffort: rec.effort,
    onUpdate: on.update,
    onPermission: on.permission,
    onExit: on.exit,
  });
}

/** Dispatches non-Claude runs to either `FxEngine` (fx) or `AcpEngine` (opencode/codex/pi/gemini). */
export async function fxEngine(shared: Shared, setup: EngineSetup): Promise<Engine> {
  const kind = engineOf(setup.rec);
  if (kind !== "fx" && kind !== "claude") return acpEngine(shared, setup, kind);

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
  if (!otherService(rec) || engineOf(rec) !== "fx") return undefined;
  const json = await settings(shared, rec, skills, servers);
  if (!json) return undefined;
  const port = await shared.listener.ready();
  const from = path.join(folderOf(shared, rec.id), "settings.json");
  writePrivateFileSync(from, JSON.stringify(json).replaceAll("127.0.0.1:" + INSIDE_PORT, "127.0.0.1:" + port));
  const to = path.join(os.homedir(), ".fx", "settings.json");
  if (!fs.existsSync(to)) writePrivateFileSync(to, "{}\n");
  return { from, to, env: { STOLOS_RUN_TOKEN: token } };
}
