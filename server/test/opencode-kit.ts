// A stand-in for his OpenCode: the addresses, records and order of events of the real one (0.0.0-dev-1639), and chats
// the tests write in. A test that wants the real one starts a separate copy; none may ever reach his.
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { OpenCodeService } from "../src/opencode/service.ts";
import { Runs } from "../src/run/runs.ts";
import { createHttpServer } from "../src/server.ts";
import { Store } from "../src/store.ts";
import type { FleetEvent, SessionRec } from "../src/types.ts";
import { request } from "./server-kit.ts";

// A home folder of its own, outside what counts as the computer's scratch folder.
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "stolos-oc-")));
process.env.HOME = path.join(ROOT, "home");
process.env.TMPDIR = path.join(ROOT, "tmp");
for (const at of [process.env.HOME, process.env.TMPDIR]) fs.mkdirSync(at);
process.on("exit", () => fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 5 }));

export const DAY = 86_400_000;
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
export async function until<T>(what: string, look: () => T | Promise<T>, ms = 6_000): Promise<NonNullable<T>> {
  for (const end = Date.now() + ms; Date.now() < end; await pause(10)) {
    const seen = await look();
    if (seen) return seen;
  }
  throw new Error("timed out: " + what);
}

type Chat = { rec: any; messages: any[]; inbox: any[]; permission: any[]; form: any[] };

export class FakeOpenCode {
  readonly file: string;
  chats = new Map<string, Chat>();
  active = new Set<string>();
  /** Everything that was asked of it, except looking. */
  got: { method: string; at: string; body: any; why?: string }[] = [];
  /** Why it does not take a message, if it does not. */
  refuses = "";
  /** What comes of summing up a chat. */
  sums: "completed" | "failed" = "completed";
  models = [
    { id: "big", providerID: "plan", name: "Big One", type: "chat", variants: [{ id: "low" }, { id: "max" }], limit: { context: 1000, output: 100 }, capabilities: { input: ["text", "image"] }, cost: [{ input: 1, output: 1 }] },
    { id: "a/small", providerID: "shop", name: "Small One", type: "chat", variants: [], limit: { context: 500 }, capabilities: { input: ["text"] }, cost: [] },
    { id: "ears", providerID: "shop", name: "Only listens", type: "audio" },
  ];
  /** What his next words make it do. Nothing unless a test says so. */
  onPrompt: (id: string, text: string) => void = () => {};
  private lines = new Set<http.ServerResponse>();
  private server: http.Server | null = null;
  private nth = 0;
  private password = "only-for-" + process.pid;

  constructor(dir: string) {
    this.file = path.join(dir, "opencode-service.json");
  }

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => void this.answer(req, res));
    await new Promise<void>((done) => this.server!.listen(0, "127.0.0.1", done));
    const { port } = this.server.address() as { port: number };
    fs.writeFileSync(this.file, JSON.stringify({ id: "x", version: "test", url: "http://127.0.0.1:" + port, pid: process.pid, password: this.password }));
  }
  async stop(): Promise<void> {
    fs.rmSync(this.file, { force: true });
    for (const line of this.lines) line.destroy();
    this.server?.closeAllConnections();
    await new Promise((done) => this.server?.close(done));
  }

  id(kind: string): string {
    return kind + "_" + String(++this.nth).padStart(6, "0");
  }
  tell(type: string, data: object): void {
    for (const line of this.lines) line.write("data: " + JSON.stringify({ id: this.id("evt"), type, data }) + "\n\n");
  }

  /** A chat that is there already. `asked` and `said` are its first request and the answer. */
  chat(folder: string, given: { id?: string; parentID?: string; title?: string; asked?: string; said?: string; time?: object; model?: object } = {}): string {
    const id = given.id ?? this.id("ses"), now = Date.now();
    // Begun before anything that was done in it.
    const time = { created: Math.min(now, ...(Object.values(given.time ?? {}) as number[])) - 1000, updated: now, ...(given.asked ? { busy: now - 900, idle: now - 100, viewed: now } : {}), ...given.time };
    const model = given.model ?? { providerID: "plan", id: "big", variant: "max" };
    this.chats.set(id, { rec: { id, title: given.title ?? "A chat", location: { directory: folder }, time, model, ...(given.parentID ? { parentID: given.parentID } : {}), ...(given.asked ? { outcome: "succeeded" } : {}) }, messages: [], inbox: [], permission: [], form: [] });
    if (given.asked) {
      this.keep(id, { type: "user", text: given.asked });
      this.keep(id, { type: "assistant", model, content: [{ type: "text", text: given.said ?? "Done." }], finish: "stop", time: { created: now - 800, completed: now - 100 } });
      this.keep(id, { type: "idle", outcome: "succeeded" });
    }
    return id;
  }
  keep(id: string, message: any): any {
    const m = { id: this.id("msg"), ...message, time: { created: Date.now(), ...message.time } };
    this.chats.get(id)!.messages.push(m);
    return m;
  }

  /** His words arrive, from whichever screen. They wait while it works. */
  says(id: string, text: string, files?: any[]): string {
    const chat = this.chats.get(id)!;
    const message = { id: this.id("msg"), type: "user", text, ...(files ? { files } : {}) };
    chat.rec.time.updated = Date.now();
    if (this.active.has(id)) {
      chat.inbox.push({ id: message.id, type: "user", delivery: "steer", payload: { text, ...(files ? { files } : {}) }, time: { created: Date.now() } });
      this.tell("session.inbox.enqueued", { sessionID: id });
      return message.id;
    }
    this.tell("session.inbox.enqueued", { sessionID: id });
    this.works(id);
    this.keep(id, message);
    this.tell("session.inbox.delivered", { sessionID: id });
    return message.id;
  }
  works(id: string): void {
    this.active.add(id);
    this.chats.get(id)!.rec.time.busy = Date.now();
    this.tell("session.execution.started", { sessionID: id });
  }
  /** It takes in what he added. */
  takes(id: string): void {
    const chat = this.chats.get(id)!;
    for (const item of chat.inbox.splice(0)) this.keep(id, { id: item.id, type: "user", ...item.payload });
    this.tell("session.inbox.delivered", { sessionID: id });
  }

  /** One answer: words as they are written, then its steps. */
  async writes(id: string, text: string, tools: { name: string; id?: string; input?: object; text?: string; metadata?: object }[] = []): Promise<void> {
    const m = this.keep(id, { type: "assistant", model: this.chats.get(id)!.rec.model, content: [] });
    const say = (type: string, more: object = {}) => this.tell("session." + type, { sessionID: id, assistantMessageID: m.id, ...more });
    say("step.started");
    if (text) {
      say("text.started", { ordinal: 0 });
      await pause(30);
      for (const delta of text.split(/(?<= )/)) say("text.delta", { ordinal: 0, delta });
      m.content.push({ type: "text", text });
      say("text.ended", { ordinal: 0, text });
    }
    for (const tool of tools) {
      const part: any = { type: "tool", id: tool.id ?? this.id("call"), name: tool.name, state: { status: "running", input: tool.input ?? {} }, time: { created: Date.now() } };
      m.content.push(part);
      say("tool.called", { callID: part.id, input: part.state.input });
      await pause(20);
      part.state = { ...part.state, status: "completed", content: [{ type: "text", text: tool.text ?? "ok" }], metadata: tool.metadata ?? {} };
      part.time.completed = Date.now();
      say("tool.success", { callID: part.id });
    }
    m.finish = tools.length ? "tool-calls" : "stop";
    m.time.completed = Date.now();
    say("step.ended");
  }
  /** The end is said first and written down a moment later. */
  async rests(id: string, outcome: "succeeded" | "failed" | "interrupted" = "succeeded", error?: string): Promise<void> {
    const chat = this.chats.get(id)!;
    this.active.delete(id);
    chat.rec.outcome = outcome;
    this.tell("session.execution." + outcome, { sessionID: id, ...(error ? { error: { message: error } } : {}) });
    await pause(25);
    this.keep(id, { type: "idle", outcome, ...(error ? { error: { message: error } } : {}) });
    chat.rec.time.idle = chat.rec.time.updated = Date.now();
  }
  /** His Stop, as the button in OpenCode does it: what waits goes on as the next request. */
  async stops(id: string): Promise<void> {
    await this.rests(id, "interrupted");
    if (!this.chats.get(id)!.inbox.length) return;
    this.works(id);
    this.takes(id);
  }
  asks(id: string, kind: "permission" | "form", raw: any): void {
    const one = { id: this.id(kind), sessionID: id, ...raw };
    this.chats.get(id)![kind].push(one);
    this.tell(kind === "permission" ? "permission.asked" : "form.created", kind === "permission" ? one : { form: one });
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url!, "http://x"), [, , kind, id, what, which, ...more] = url.pathname.split("/").map(decodeURIComponent);
    const send = (status: number, body?: unknown) => {
      if (!res.writableEnded) res.writeHead(status, { "content-type": "application/json" }).end(body === undefined ? "" : JSON.stringify(body));
    };
    if (req.headers.authorization !== "Basic " + Buffer.from("opencode:" + this.password).toString("base64")) return send(401, { message: "Who are you?" });
    if (kind === "event") {
      res.writeHead(200, { "content-type": "text/event-stream" });
      this.lines.add(res);
      req.on("close", () => this.lines.delete(res));
      return void res.write('data: {"id":"evt_0","type":"server.connected","data":{}}\n\n');
    }
    let said = "";
    for await (const part of req) said += part;
    const body = said ? JSON.parse(said) : undefined, method = req.method!;
    if (method !== "GET") this.got.push({ method, at: [id, what, which, ...more].filter(Boolean).join("/"), body, ...(url.searchParams.has("message") ? { why: url.searchParams.get("message")! } : {}) });
    if (kind === "model") return send(200, { data: id === "default" ? (this.models[0] ?? null) : this.models });
    if (kind === "provider") return send(200, { data: [{ id: "plan", name: "My Plan" }, { id: "shop", name: "The Shop" }] });
    if (!id && method === "GET") {
      const parent = url.searchParams.get("parentID");
      const all = [...this.chats.values()].map((c) => c.rec).filter((r) => (parent === "null" ? !r.parentID : r.parentID === parent)).sort((a, b) => b.time.updated - a.time.updated);
      return send(200, { data: all, cursor: {} });
    }
    if (!id) {
      const { rec } = this.chats.get(this.chat(body.location.directory, { id: body.id, title: "", model: body.model }))!;
      return send(200, { data: Object.assign(rec, body.permissions ? { permissions: body.permissions } : {}) });
    }
    if (id === "active") return send(200, { data: Object.fromEntries([...this.active].map((a) => [a, { type: "running" }])) });
    const chat = this.chats.get(id);
    if (!chat) return send(404, { message: "Session not found: " + id });
    if (!what) {
      if (method === "GET") return send(200, { data: chat.rec });
      if (method === "DELETE") this.chats.delete(id);
      else Object.assign(chat.rec, body);
      send(204);
      return this.tell(method === "DELETE" ? "session.deleted" : "permissions" in body ? "session.permissions" : "session.renamed", { sessionID: id });
    }
    if (what === "message" && which) return send(200, { data: chat.messages.find((m) => m.id === which) });
    if (what === "message") {
      const [from, size] = (url.searchParams.get("cursor") ?? "0," + url.searchParams.get("limit")).split(",").map(Number) as [number, number];
      const kind = url.searchParams.get("type"), all = chat.messages.filter((m) => !kind || m.type === kind);
      if (url.searchParams.get("order") !== "asc") all.reverse();
      return send(200, { data: all.slice(from, from + size), cursor: from + size < all.length ? { next: from + size + "," + size } : {} });
    }
    if (what === "diff") return send(200, { data: [] });
    if (method === "GET") return send(200, { data: chat[what as "inbox" | "permission" | "form"] });
    if (what === "prompt" && this.refuses) return send(404, { message: this.refuses });
    send(204);
    if (what === "prompt") {
      this.says(id, body.text, body.files?.map((f: any) => ({ mime: /^data:([^;]+)/.exec(f.uri)![1], data: f.uri.split(",")[1], name: f.name })));
      this.onPrompt(id, body.text);
    } else if (what === "interrupt") await (url.searchParams.get("resume") === "true" ? this.stops(id) : this.rests(id, "interrupted"));
    else if (what === "compact") {
      const m = this.keep(id, { type: "compaction", status: "running", reason: "manual" });
      this.tell("session.compaction.started", { sessionID: id });
      await new Promise((go) => setTimeout(go, 400));
      Object.assign(m, { status: this.sums }, this.sums === "failed" ? { error: { message: "Compaction produced no summary" } } : { summary: "s" });
      this.tell("session.compaction." + (this.sums === "failed" ? "failed" : "ended"), { sessionID: id, ...(this.sums === "failed" ? { error: { message: "Compaction produced no summary" } } : {}) });
    }
    else if (what === "model") (chat.rec.model = body.model, this.tell("session.model.selected", { sessionID: id }));
    else if (what === "view") (chat.rec.time.viewed = body.idle, this.tell("session.viewed", { sessionID: id }));
    else if (what === "inbox") (chat.inbox = chat.inbox.filter((i) => i.id !== which), this.tell("session.inbox.cancelled", { sessionID: id }));
    else if (what === "permission") (chat.permission = [], this.tell("permission.replied", { sessionID: id, requestID: which, reply: body.decision }));
    else if (what === "form") (chat.form = [], method === "DELETE" ? this.tell("form.cancelled", { sessionID: id, id: which }) : this.tell("form.replied", { sessionID: id, id: which, answer: body.answer }));
  }
}

/** Stolos on a stand-in OpenCode, with a home folder that holds two projects. */
export async function both(t: { after: (fn: () => unknown) => void }, before: (oc: FakeOpenCode, folder: (name: string) => string) => void = () => {}) {
  const dir = fs.mkdtempSync(path.join(os.homedir(), "t-"));
  const folder = (name: string) => {
    const at = path.join(dir, name);
    fs.mkdirSync(at, { recursive: true });
    return at;
  };
  const oc = new FakeOpenCode(dir);
  before(oc, folder);
  await oc.start();
  const store = new Store(path.join(dir, "data"));
  store.load();
  const seen: FleetEvent[] = [];
  const open = () => {
    const runs = new Runs({ store, fxPath: path.join(dir, "no-fx"), openCode: new OpenCodeService({ STOLOS_OPENCODE_SERVICE: oc.file }) });
    runs.subscribe((ev) => void seen.push(ev));
    return runs;
  };
  const runs = open();
  const server = createHttpServer({ runs, store, staticDir: dir, port: 1 });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as { port: number };
  t.after(async () => {
    await runs.dispose();
    server.closeAllConnections();
    server.close();
    await oc.stop();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  await until("OpenCode is here", () => runs.chats!.here);
  const api = async (method: string, at: string, body?: unknown) => {
    const res = await request(port, method, "/api/" + at, { headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, ...(res.text ? JSON.parse(res.text) : {}) } as any;
  };
  const row = (id: string): SessionRec | undefined => store.getSession(id);
  const of = (id: string, ...types: string[]) => seen.filter((ev) => ev.sessionId === id && (!types.length || types.includes(ev.type)));
  const words = (events: FleetEvent[]) => events.filter((e) => e.type === "message.delta").map((e) => e.data.text).join("");
  return { dir, folder, oc, store, runs, seen, api, row, of, words };
}