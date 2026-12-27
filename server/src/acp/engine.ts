// Universal ACP v1 Engine supporting opencode, claude-agent-acp, codex-acp, fx, pi-acp and gemini --acp.
// Zero runtime npm dependencies: built directly on Stolos's RpcProcess + bwrap/pasta sandbox.
import path from "node:path";
import { boxCommand, guardGit, prepareBox, type BoxSpec } from "../box.ts";
import { RpcProcess } from "../rpc.ts";
import type { Engine, Started } from "../run/engine.ts";
import { endRunChildren, RUN_ENV } from "../run/run-children.ts";
import type { ConfigOption, EngineKind } from "../types.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { APP_VERSION } from "../version.ts";
import {
  formatBracketedModel,
  normalizeConfigOptions,
  normalizeUpdate,
  supportsHttpMcp,
  supportsSessionFork,
  supportsSessionSystemPrompt,
  supportsSteering,
} from "./stream-map.ts";

export type AcpEngineOptions = {
  engine: EngineKind;
  command: string;
  args: string[];
  cwd: string;
  runId?: string;
  box: BoxSpec | null;
  env?: Record<string, string>;
  logFile: string;
  systemPrompt: { type: "text"; text: string }[];
  mcpServers: unknown[];
  /** Initial model & effort to apply right after session/new. */
  initialModel?: string;
  initialEffort?: string;
  onUpdate: (update: any) => void;
  onPermission: (params: any) => Promise<unknown>;
  onExit: () => void;
};

export class AcpEngine implements Engine {
  private conn: RpcProcess | null = null;
  private opts: AcpEngineOptions;
  private unguard: () => void = () => {};
  private isStale: () => boolean = () => false;
  private pendingSystemPrompt: string | null = null;
  private rawModels: unknown = null;
  private canFork = false;
  private currentModelId = "";
  sessionId = "";
  steering = false;
  closed = false;

  constructor(opts: AcpEngineOptions) { this.opts = opts; }
  get alive(): boolean { return Boolean(this.conn && !this.conn.exited && !this.closed); }
  get stale(): boolean { return this.isStale(); }

  async start(resume: string | null): Promise<Started> {
    const o = this.opts;
    ensurePrivateDir(path.dirname(o.logFile));
    writePrivateFileSync(o.logFile, "", "a");

    let command = o.command;
    let argv = [...o.args];
    if (o.box) {
      await prepareBox(o.box.project, o.box.reads);
      const boxed = boxCommand(o.box, [o.command, ...o.args]);
      command = boxed.command;
      argv = boxed.args;
      this.isStale = boxed.isStale;
    }
    if (this.closed) throw new Error("The run was closed");
    if (o.box) this.unguard = guardGit(o.box.project);

    const env = o.box
      ? undefined
      : { ...process.env, ...(o.env ?? {}), ...(o.runId ? { [RUN_ENV]: o.runId } : {}) };
    const conn = new RpcProcess(`${o.engine} acp`, { command, args: argv, cwd: o.cwd, ...(env ? { env } : {}) });
    this.conn = conn;

    let said = "";
    conn.onLog = (line) => {
      said = (said + line).slice(-600);
      try { appendPrivateFileSync(o.logFile, line); } catch { /* diagnostics only */ }
    };
    conn.onNotification = (method, params) => {
      if (method === "session/update" && !this.closed && params?.update) {
        o.onUpdate(normalizeUpdate(o.engine, params.update));
      }
    };
    conn.onRequest = (method, params, id) => {
      if (method !== "session/request_permission" || this.closed) {
        conn.respondError(id, -32601, "Not available in Stolos: " + method);
        return;
      }
      void o.onPermission(params).then(
        (result) => conn.respond(id, result),
        (err) => conn.respondError(id, -32603, String((err as Error).message || err)),
      );
    };
    conn.onExit = () => {
      this.unguard();
      if (!this.closed) o.onExit();
    };

    try {
      return await this.handshake(conn, resume);
    } catch (err) {
      await this.close();
      const why = said.trim().split("\n").pop();
      if (why && !String((err as Error).message || "").includes(why)) (err as Error).message += ": " + why;
      throw err;
    }
  }

  private async handshake(conn: RpcProcess, resume: string | null): Promise<Started> {
    const o = this.opts;
    const init = await conn.request(
      "initialize",
      {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } },
        clientInfo: { name: "fleet-ide", title: "Stolos", version: APP_VERSION },
      },
      30_000,
    );
    const caps = init?.agentCapabilities ?? {};
    this.steering = supportsSteering(caps);
    this.canFork = supportsSessionFork(caps);

    const mcpServers = supportsHttpMcp(caps) ? o.mcpServers : [];
    const promptText = o.systemPrompt.map((b) => b.text).filter(Boolean).join("\n\n");
    const useNativePrompt = supportsSessionSystemPrompt(caps);
    this.pendingSystemPrompt = !useNativePrompt && promptText ? promptText : null;

    const systemPromptParam =
      useNativePrompt && o.systemPrompt.length
        ? o.engine === "codex"
          ? { systemPrompt: { mode: "append", content: o.systemPrompt } }
          : { systemPrompt: o.systemPrompt }
        : {};
    const setup: Record<string, unknown> = {
      cwd: o.cwd,
      mcpServers,
      ...systemPromptParam,
    };

    let res: any = null;
    let resumeLost = false;
    if (resume) {
      try {
        res = await conn.request("session/resume", { sessionId: resume, ...setup }, 30_000);
        this.sessionId = resume;
      } catch (err) {
        if (!/session.*not\s*found|unknown session|not supported|method not found/i.test(String((err as Error).message || err))) throw err;
        resumeLost = true;
      }
    }
    if (!this.sessionId) {
      res = await conn.request("session/new", setup, 30_000);
      if (!res?.sessionId) throw new Error(`${o.engine} did not return a session id`);
      this.sessionId = String(res.sessionId);
    }

    this.rawModels = res?.models ?? null;
    let configOptions = normalizeConfigOptions(res?.configOptions, this.rawModels);
    this.currentModelId = String(configOptions.find((c) => c.id === "model")?.currentValue ?? "");

    if (o.initialModel) {
      const applied = await this.setOption("model", o.initialModel).catch(() => null);
      if (applied) configOptions = applied;
    }
    if (o.initialEffort) {
      const applied = await this.setOption("effort", o.initialEffort).catch(() => null);
      if (applied) configOptions = applied;
    }

    return { sessionId: this.sessionId, configOptions, steering: this.steering, resumeLost };
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs = 0): Promise<any> {
    if (!this.conn) return Promise.reject(new Error(`${this.opts.engine} is not running`));
    return this.conn.request(method, { sessionId: this.sessionId, ...params }, timeoutMs);
  }

  async prompt(blocks: unknown[], timeoutMs = 0): Promise<any> {
    let payload = blocks;
    if (this.pendingSystemPrompt) {
      const sys = this.pendingSystemPrompt;
      this.pendingSystemPrompt = null;
      payload = [{ type: "text", text: `[System instructions]\n${sys}` }, ...blocks];
    }
    const res = await this.request("session/prompt", { prompt: payload }, timeoutMs);
    return res?.stopReason === "refusal" ? { ...res, forgotten: true } : res;
  }

  async steer(text: string, timeoutMs: number): Promise<string> {
    const meta = this.opts.engine === "fx" ? { _meta: { fx: { steer: true } } } : {};
    const res = await this.request("session/prompt", { prompt: [{ type: "text", text }], ...meta }, timeoutMs);
    return String(res?._meta?.fx?.steering || "absorbed");
  }

  async setOption(configId: string, value: string): Promise<ConfigOption[] | null> {
    // codex-acp encodes reasoning effort as "model[effort]" on the model option when no native effort option exists.
    let targetId = configId;
    let targetVal = value;
    if (this.opts.engine === "codex" && configId === "effort" && this.currentModelId) {
      targetId = "model";
      targetVal = formatBracketedModel(this.currentModelId, value);
    }
    const res = await this.request("session/set_config_option", { configId: targetId, value: targetVal }, 15_000);
    if (configId === "model") this.currentModelId = value;
    return Array.isArray(res?.configOptions) ? normalizeConfigOptions(res.configOptions, this.rawModels) : null;
  }

  /** Fork the current ACP session into an independent branch when supported by the adapter. */
  async fork(): Promise<string | null> {
    if (!this.canFork || !this.sessionId) return null;
    const res = await this.request("session/fork", { cwd: this.opts.cwd }, 15_000).catch(() => null);
    return typeof res?.sessionId === "string" ? res.sessionId : null;
  }

  compact(): Promise<any> { return this.prompt([{ type: "text", text: "/compact" }], 120_000); }
  rename(title: string): Promise<unknown> { return this.prompt([{ type: "text", text: "/rename " + title }], 15_000); }
  cancel(): void { this.conn?.notify("session/cancel", { sessionId: this.sessionId }); }

  async close(forget = false): Promise<void> {
    const conn = this.conn;
    if (!conn) { this.closed = true; return; }
    if (forget && !conn.exited && this.sessionId) {
      await Promise.race([
        this.request("session/close", {}, 5_000).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 800).unref()),
      ]);
    }
    this.closed = true;
    await conn.close();
    await endRunChildren(this.opts.runId);
    this.unguard();
  }
}
