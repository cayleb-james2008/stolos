import path from "node:path";
import type { PromptImage } from "../types.ts";
import { RpcProcess } from "../rpc.ts";
import { APP_VERSION } from "../version.ts";
import { appendPrivateFileSync, ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { boxCommand, guardGit, prepareBox } from "../box.ts";
import type { BoxSpec } from "../box.ts";
import { endRunChildren, RUN_ENV } from "./run-children.ts";

/** For an fx outside the box: one file it sees in place of another, and what it needs in its environment. */
export type Unboxed = { from: string; to: string; env: Record<string, string> };

export type EngineOptions = {
  fxPath: string;
  cwd: string;
  /** The run this engine belongs to: its programs carry this name in their environment. */
  runId?: string;
  /** null runs fx on the computer itself ("Whole computer", or no box available). */
  box: (BoxSpec & { extraReadOnly?: { from: string; to: string }[] }) | null;
  permission: "full-access" | "ask";
  /** His choice. A saved session remembers its old service, and would ask for that sign-in first. */
  model?: { provider: string; model: string };
  unboxed?: Unboxed;
  logFile: string;
  systemPrompt: { type: "text"; text: string }[];
  mcpServers: unknown[];
  onUpdate: (update: any) => void;
  /** An fx request (only permission requests are expected). Return the JSON-RPC result. */
  onPermission: (params: any) => Promise<unknown>;
  onExit: () => void;
};

export type Started = { sessionId: string; configOptions: any[]; steering: boolean; resumeLost: boolean };

/** The program that does the work of one run: fx, or his own Claude Code. */
export interface Engine {
  readonly sessionId: string;
  /** Takes a message while it works. */
  readonly steering: boolean;
  readonly alive: boolean;
  /** Its box no longer covers everything that has to be hidden, so it must be started again. */
  readonly stale: boolean;
  start(resume: string | null): Promise<Started>;
  /** `forgotten` in the answer: it does not remember this message. */
  prompt(blocks: unknown[], timeoutMs?: number): Promise<any>;
  /** Whether a picture can go with it. */
  readonly takesPictures?: boolean;
  /** "absorbed" or "dropped"; rejects when the turn ended before the message was taken. */
  steer(text: string, timeoutMs: number, images?: PromptImage[]): Promise<string>;
  setOption(configId: string, value: string): Promise<any[] | null>;
  compact(): Promise<any>;
  /** Names its own saved session, where it keeps such a name. */
  rename(title: string): Promise<unknown>;
  /** Forks the engine session into a new branch when supported. */
  fork?(): Promise<string | null>;
  cancel(): void;
  close(forget?: boolean): Promise<void>;
}

/** One fx process serving one run. */
export class FxEngine implements Engine {
  private conn: RpcProcess | null = null;
  private opts: EngineOptions;
  sessionId = "";
  steering = false;
  closed = false;
  /** Ends the watch on the project's git folder; held while this process's box can write there. */
  private unguard: () => void = () => {};
  private isStale: () => boolean = () => false;

  constructor(opts: EngineOptions) {
    this.opts = opts;
  }

  get alive(): boolean {
    return Boolean(this.conn && !this.conn.exited && !this.closed);
  }

  /** The project now holds something to hide that this box does not cover. */
  get stale(): boolean {
    return this.isStale();
  }

  async start(resume: string | null): Promise<Started> {
    const o = this.opts;
    const args = ["acp", "--permission-mode", o.permission, ...(o.model ? ["--provider", o.model.provider, "--model", o.model.model] : [])];
    ensurePrivateDir(path.dirname(o.logFile));
    writePrivateFileSync(o.logFile, "", "a");
    // Inside the box the log folder is not writable; stderr is still captured below.
    if (!o.box) args.push("--log-file", o.logFile);
    let command = o.fxPath;
    let argv = args;
    if (!o.box && o.unboxed) {
      // The whole computer as it is, with one file laid over another for this process only.
      command = "bwrap";
      argv = ["--die-with-parent", "--dev-bind", "/", "/", "--ro-bind", o.unboxed.from, o.unboxed.to, "--", o.fxPath, ...args];
    }
    if (o.box) {
      await prepareBox(o.box.project, o.box.reads);
      const boxed = boxCommand(o.box, [o.fxPath, ...args]);
      command = boxed.command;
      this.isStale = boxed.isStale;
      argv = boxed.args;
    }
    if (this.closed) throw new Error("The run was closed");
    if (o.box) this.unguard = guardGit(o.box.project);
    const env = o.box ? undefined : { ...process.env, ...o.unboxed?.env, ...(o.runId ? { [RUN_ENV]: o.runId } : {}) };
    const conn = new RpcProcess("fx acp", { command, args: argv, cwd: o.cwd, ...(env ? { env } : {}) });
    this.conn = conn;
    let said = "";
    conn.onLog = (line) => {
      said = (said + line).slice(-600);
      try {
        appendPrivateFileSync(o.logFile, line);
      } catch {
        // diagnostics only
      }
    };
    conn.onNotification = (method, params) => {
      if (method === "session/update" && !this.closed && params?.update) o.onUpdate(params.update);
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
      // fx's own words say why; "exited (code 1)" alone helps nobody.
      const why = said.trim().split("\n").pop();
      if (why) (err as Error).message += ": " + why;
      throw err;
    }
  }

  private async handshake(conn: RpcProcess, resume: string | null): Promise<Started> {
    const o = this.opts;
    const init = await conn.request(
      "initialize",
      { protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } }, clientInfo: { name: "fleet-ide", title: "Stolos", version: APP_VERSION } },
      30_000,
    );
    this.steering = Boolean(init?.agentCapabilities?._meta?.fx?.steering);
    const setup = { cwd: o.cwd, mcpServers: o.mcpServers, systemPrompt: o.systemPrompt };
    let res: any = null;
    let resumeLost = false;
    if (resume) {
      try {
        res = await conn.request("session/resume", { sessionId: resume, ...setup }, 30_000);
        this.sessionId = resume;
      } catch (err) {
        if (!/session.*not\s*found|unknown session/i.test(String((err as Error).message || err))) throw err;
        resumeLost = true;
      }
    }
    if (!this.sessionId) {
      res = await conn.request("session/new", setup, 30_000);
      if (!res?.sessionId) throw new Error("fx did not return a session id");
      this.sessionId = res.sessionId;
    }
    return { sessionId: this.sessionId, configOptions: Array.isArray(res?.configOptions) ? res.configOptions : [], steering: this.steering, resumeLost };
  }

  private request(method: string, params: Record<string, unknown>, timeoutMs = 0): Promise<any> {
    if (!this.conn) return Promise.reject(new Error("fx is not running"));
    return this.conn.request(method, { sessionId: this.sessionId, ...params }, timeoutMs);
  }

  /** What the model service turned down is not part of fx's conversation afterwards. */
  async prompt(blocks: unknown[], timeoutMs = 0): Promise<any> {
    const res = await this.request("session/prompt", { prompt: blocks }, timeoutMs);
    return res?.stopReason === "refusal" ? { ...res, forgotten: true } : res;
  }

  /** "absorbed" or "dropped"; rejects when the turn ended before fx took the message. */
  async steer(text: string, timeoutMs: number): Promise<string> {
    const res = await this.request("session/prompt", { prompt: [{ type: "text", text }], _meta: { fx: { steer: true } } }, timeoutMs);
    return String(res?._meta?.fx?.steering || "absorbed");
  }

  async setOption(configId: string, value: string): Promise<any[] | null> {
    const res = await this.request("session/set_config_option", { configId, value }, 15_000);
    return Array.isArray(res?.configOptions) ? res.configOptions : null;
  }

  compact(): Promise<any> {
    return this.prompt([{ type: "text", text: "/compact" }], 120_000);
  }

  rename(title: string): Promise<unknown> {
    return this.prompt([{ type: "text", text: "/rename " + title }], 15_000);
  }

  cancel(): void {
    this.conn?.notify("session/cancel", { sessionId: this.sessionId });
  }

  /** `forget` also tells fx to end its stored session. */
  async close(forget = false): Promise<void> {
    const conn = this.conn;
    if (!conn) {
      this.closed = true;
      return;
    }
    if (forget && !conn.exited && this.sessionId) {
      await Promise.race([
        this.request("session/close", {}, 5000).catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 800).unref()),
      ]);
    }
    this.closed = true;
    await conn.close();
    await endRunChildren(this.opts.runId);
    this.unguard();
  }
}
