// The line to one of his tool servers (MCP): a program started here, or an address. It works with his rights and outside
// every box, so nothing here decides who may use it; that is run/server-tools.ts.
import http from "node:http";
import https from "node:https";
import os from "node:os";
import { RpcProcess } from "../rpc.ts";
import { APP_VERSION } from "../version.ts";

export type Spec = { command: string[]; env: Record<string, string>; cwd?: string } | { url: string; headers: Record<string, string> };
export type Tool = { name: string; description?: string; [more: string]: unknown };
/** What a server says about itself and its tools. */
export type Offer = { tools: Tool[]; instructions?: string };
export type Answer = { content: any[]; isError?: boolean; [more: string]: unknown };
export type ToolLine = {
  offer: Offer;
  call(tool: string, args: unknown, signal?: AbortSignal): Promise<Answer>;
  close(): Promise<void>;
  readonly gone: boolean;
};

type Line = {
  ask(method: string, params: object, signal?: AbortSignal): Promise<any>;
  tell(method: string, params?: object): void;
  close(): Promise<void>;
  readonly gone: boolean;
  /** What the server said last before it went, if anything. */
  readonly said: string;
};

// The last revision that begins with a handshake. Servers made for the later ones still answer it.
const VERSION = "2025-11-25";
const START_MS = 30_000;
const MAX_ANSWER = 32 * 1024 * 1024;
const MAX_TOOLS = 500;

/** What a server may ask of us: only whether we are still there. */
const reply = (msg: any): object => ({ jsonrpc: "2.0", id: msg.id, ...(msg.method === "ping" ? { result: {} } : { error: { code: -32601, message: "Not available in Stolos" } }) });

function program(name: string, { command, env, cwd }: Extract<Spec, { command: string[] }>): Line {
  const rpc = new RpcProcess(name, { command: command[0]!, args: command.slice(1), cwd: cwd ?? os.homedir(), env: { ...process.env, ...env } });
  let said = "";
  rpc.onLog = (text) => (said = (said + text).slice(-2000));
  rpc.onRequest = (method, _params, id) => (method === "ping" ? rpc.respond(id, {}) : rpc.respondError(id, -32601, "Not available in Stolos"));
  return {
    ask: (method, params, signal) => rpc.request(method, params, 0, signal),
    tell: (method, params) => rpc.notify(method, params),
    close: () => rpc.close(),
    get gone() {
      return rpc.exited;
    },
    get said() {
      return said.trim().split("\n").pop() ?? "";
    },
  };
}

/** The message with this id, out of one JSON answer or a stream of events; what else comes along goes to `other`. */
async function messageIn(res: http.IncomingMessage, id: number, other: (msg: any) => void): Promise<any> {
  const stream = /event-stream/.test(res.headers["content-type"] ?? "");
  res.setEncoding("utf8");
  let text = "";
  for await (const part of res as AsyncIterable<string>) {
    const from = Math.max(0, text.length - 1);
    text += part.replaceAll("\r", "");
    if (text.length > MAX_ANSWER) throw new Error("Its answer is too large.");
    if (!stream) continue;
    for (let end = text.indexOf("\n\n", from); end >= 0; end = text.indexOf("\n\n")) {
      const data = text.slice(0, end).split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5)).join("\n");
      text = text.slice(end + 2);
      if (!data.trim()) continue;
      const msg = JSON.parse(data);
      if (msg.id === id && !msg.method) return msg;
      other(msg);
    }
  }
  if (stream) throw new Error("It ended its answer too early.");
  const all = [JSON.parse(text)].flat();
  return all.find((msg) => msg?.id === id) ?? all[0];
}

function address(name: string, { url, headers }: Extract<Spec, { url: string }>): Line {
  let session: string | undefined;
  let version: string | undefined;
  let nextId = 1;
  let gone = false;
  const request = url.startsWith("https:") ? https.request : http.request;
  // Not fetch: that gives up on an answer that takes more than five minutes.
  const send = (method: "POST" | "DELETE", body?: object, signal?: AbortSignal) =>
    new Promise<http.IncomingMessage>((resolve, reject) => {
      const own = { "content-type": "application/json", accept: "application/json, text/event-stream", ...(session ? { "mcp-session-id": session } : {}), ...(version ? { "mcp-protocol-version": version } : {}) };
      const req = request(url, { method, signal, headers: { ...headers, ...own } }, resolve);
      req.on("error", (err) => reject(signal?.aborted ? new Error("Stopped") : new Error(name + " does not answer (" + ((err as NodeJS.ErrnoException).code ?? err.message) + ")")));
      req.end(body && JSON.stringify(body));
    });
  const tell = (msg: object) => void send("POST", msg).then((res) => res.resume(), () => {});
  return {
    async ask(method, params, signal) {
      const id = nextId++;
      const res = await send("POST", { jsonrpc: "2.0", id, method, params }, signal);
      session ??= res.headers["mcp-session-id"] as string | undefined;
      const { statusCode = 0 } = res;
      if (statusCode === 401 || statusCode === 403) {
        res.resume();
        throw new Error(name + " wants a sign-in that Stolos does not have");
      }
      // It has forgotten us, after a restart for example, and has done nothing.
      if (statusCode === 404 && session) {
        gone = true;
        res.resume();
        throw Object.assign(new Error(name + " has forgotten this session"), { unheard: true });
      }
      const msg = await messageIn(res, id, (other) => other.method && other.id !== undefined && tell(reply(other))).catch((err) => {
        throw signal?.aborted ? new Error("Stopped") : statusCode >= 400 ? new Error(name + " answered with an error (" + statusCode + ")") : err;
      });
      if (msg?.error) throw new Error(String(msg.error.message ?? "It answered with an error."));
      if (statusCode >= 400 || !msg?.result) throw new Error(name + " answered with an error (" + statusCode + ")");
      if (method === "initialize") version = msg.result.protocolVersion;
      return msg.result;
    },
    tell: (method, params) => tell({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }),
    async close() {
      gone = true;
      if (session) await send("DELETE", undefined, AbortSignal.timeout(2000)).then((res) => res.resume(), () => {});
    },
    get gone() {
      return gone;
    },
    said: "",
  };
}

/** Starts a server, or says hello to it, and asks what it offers. */
export async function connect(name: string, spec: Spec, startMs = START_MS): Promise<ToolLine> {
  const line = "url" in spec ? address(name, spec) : program(name, spec);
  const soon = AbortSignal.timeout(startMs);
  try {
    const hello = await line.ask("initialize", { protocolVersion: VERSION, capabilities: {}, clientInfo: { name: "stolos", title: "Stolos", version: APP_VERSION } }, soon);
    line.tell("notifications/initialized");
    const tools: Tool[] = [];
    for (let cursor: string | undefined, first = true; first || (cursor && tools.length < MAX_TOOLS); first = false) {
      const page: any = await line.ask("tools/list", cursor ? { cursor } : {}, soon);
      tools.push(...(Array.isArray(page.tools) ? page.tools : []).filter((tool: any) => typeof tool?.name === "string"));
      cursor = page.nextCursor;
    }
    return {
      offer: { tools, ...(typeof hello.instructions === "string" ? { instructions: hello.instructions } : {}) },
      call: async (tool, args, signal) => {
        const answer = await line.ask("tools/call", { name: tool, arguments: args ?? {} }, signal);
        return { ...answer, content: Array.isArray(answer.content) ? answer.content : [] };
      },
      close: () => line.close(),
      get gone() {
        return line.gone;
      },
    };
  } catch (err) {
    const why = soon.aborted ? name + " did not start in time" : String((err as Error).message || err);
    const said = line.said;
    await line.close();
    throw new Error(why + (said ? ": " + said : ""));
  }
}
