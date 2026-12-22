import type http from "node:http";

const MAX_BODY = 256 * 1024;
const MAX_COMMAND = 8 * 1024;
const PING_MS = 15_000;
/** Control, direction and zero-width characters: with them a card can read differently from what bash runs. */
export const HIDDEN = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

export type PlanStep = { text: string; state: "todo" | "doing" | "done" };
export type Choice = { title: string; text?: string; pick?: boolean };
export type DoorTools = {
  check(command?: string): Promise<string>;
  runOutside(command: string, why: string): Promise<string>;
  askHim(question: string, choices: Choice[], show: string): Promise<string>;
  plan(steps: PlanStep[]): void;
  /** Only there when he has a folder with notes. */
  note?(text: string): string;
};

const TOOLS = [
  {
    name: "check",
    description: "Run a test, type check, lint or build command to its end and get the whole result in one step: passed or failed, which tests fail, and which of those already failed before your change. Without a command it runs this project's own check.",
    inputSchema: { type: "object", properties: { command: { type: "string", description: "The plain command, without tail, grep or || true" } } },
  },
  {
    name: "ask_him",
    description: "Ask him something only he can decide, and wait for his answer. Use it instead of ending your reply with a question.",
    inputSchema: {
      type: "object",
      properties: {
        question: { type: "string", description: "One plain question" },
        choices: {
          type: "array",
          items: { type: "object", properties: { title: { type: "string" }, text: { type: "string", description: "What it means for him, in one line" }, pick: { type: "boolean", description: "The one you recommend" } }, required: ["title"] },
          description: "Up to 5 short answers to offer",
        },
        show: { type: "string", description: "What he needs to see to decide, if anything: a few words, or ui blocks such as compare, images or table" },
      },
      required: ["question"],
    },
  },
  {
    name: "run_outside",
    description: "Run one exact command on his computer, outside the box, after he says yes. Use only for what the job itself needs outside: push, deploy, restart a service, change files elsewhere, talk to a local app.",
    inputSchema: { type: "object", properties: { command: { type: "string" }, why: { type: "string", description: "One plain line he can read" } }, required: ["command", "why"] },
  },
  {
    name: "plan",
    description: "Show him the steps of a big job and how far each one is. Send the whole list every time.",
    inputSchema: {
      type: "object",
      properties: { steps: { type: "array", items: { type: "object", properties: { text: { type: "string" }, state: { type: "string", enum: ["todo", "doing", "done"] } }, required: ["text", "state"] } } },
      required: ["steps"],
    },
  },
];
const NOTE_TOOL = {
  name: "note",
  description: "Write one line into his note on this project, for the next agent: a decision he made, a trap you hit, or what is left to do. Not what you changed.",
  inputSchema: { type: "object", properties: { text: { type: "string", description: "One plain line, at most 400 characters" } }, required: ["text"] },
};

const MAX_SHOW = 40_000;
const plain = (text: unknown, max: number): string => (typeof text === "string" || typeof text === "number" ? String(text).replace(HIDDEN, "").trim().slice(0, max) : "");

/** Models send plain strings as often as objects. Two answers of one name would be one answer. */
function readChoices(list: unknown): Choice[] {
  const out: Choice[] = [];
  for (const c of Array.isArray(list) ? list : []) {
    const given: Record<string, unknown> = c && typeof c === "object" ? (c as Record<string, unknown>) : { title: c };
    const title = plain(given.title ?? given.label, 80);
    const text = plain(given.text, 240);
    if (title && out.length < 5 && !out.some((o) => o.title === title)) out.push({ title, ...(text ? { text } : {}), ...(given.pick === true ? { pick: true } : {}) });
  }
  return out;
}

/** Why a command cannot be shown to him as it is, or null. */
function unshowable(command: unknown): string | null {
  if (typeof command !== "string" || !command.trim() || Buffer.byteLength(command) > MAX_COMMAND) return "The command must be a non-empty string under 8 KB.";
  if (command.search(HIDDEN) >= 0) return "Not shown to him: the command holds invisible or control characters. Write it in plain characters, with newlines and tabs only.";
  return null;
}

async function call(tools: DoorTools, name: string, args: any): Promise<{ text: string; isError?: boolean }> {
  if (name === "run_outside" || (name === "check" && args?.command !== undefined)) {
    const no = unshowable(args?.command);
    if (no) return { text: no, isError: true };
  }
  if (name === "run_outside") return { text: await tools.runOutside(args.command, String(args.why ?? "").replace(HIDDEN, "").slice(0, 500)) };
  if (name === "check") return { text: await tools.check(args?.command) };
  if (name === "ask_him" && typeof args?.question === "string" && args.question.trim()) {
    return { text: await tools.askHim(plain(args.question, 1000), readChoices(args.choices), plain(args.show, MAX_SHOW)) };
  }
  if (name === "plan" && Array.isArray(args?.steps)) {
    tools.plan(
      args.steps.slice(0, 40).map((s: any) => ({ text: String(s?.text ?? "").slice(0, 200), state: s?.state === "done" || s?.state === "doing" ? s.state : "todo" })),
    );
    return { text: "Shown." };
  }
  if (name === "note" && tools.note && typeof args?.text === "string") return { text: tools.note(args.text.replace(HIDDEN, "").slice(0, 4000)) };
  return { text: "Unknown tool or arguments.", isError: true };
}

/** The MCP side of the listener: the only way from inside the box to him. The caller has
 *  already checked the token. */
export async function serveDoor(req: http.IncomingMessage, res: http.ServerResponse, tools: DoorTools): Promise<void> {
  const reply = (status: number, body?: unknown) => {
    res.writeHead(status, body ? { "content-type": "application/json" } : {});
    res.end(body ? JSON.stringify(body) : undefined);
  };
  if (req.method !== "POST") return reply(405);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) return reply(413);
    chunks.push(chunk as Buffer);
  }
  let msg: any;
  try {
    msg = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    return reply(400);
  }
  if (msg?.id === undefined) return reply(202);
  const result = (value: unknown) => ({ jsonrpc: "2.0", id: msg.id, result: value });
  switch (msg.method) {
    case "initialize":
      return reply(200, result({ protocolVersion: msg.params?.protocolVersion || "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "stolos", version: "1" } }));
    case "ping":
      return reply(200, result({}));
    case "tools/list":
      return reply(200, result({ tools: tools.note ? [...TOOLS, NOTE_TOOL] : TOOLS }));
    case "tools/call": {
      // He may take an hour to answer, so keep the connection visibly alive.
      const stream = String(req.headers.accept || "").includes("text/event-stream");
      let ping: NodeJS.Timeout | null = null;
      if (stream) {
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
        res.write(": waiting\n\n");
        ping = setInterval(() => res.write(": waiting\n\n"), PING_MS);
        ping.unref();
      }
      try {
        const out = await call(tools, String(msg.params?.name), msg.params?.arguments);
        const body = result({ content: [{ type: "text", text: out.text }], isError: Boolean(out.isError) });
        if (stream) res.end("event: message\ndata: " + JSON.stringify(body) + "\n\n");
        else reply(200, body);
      } finally {
        if (ping) clearInterval(ping);
      }
      return;
    }
    default:
      return reply(200, { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Unknown method" } });
  }
}
