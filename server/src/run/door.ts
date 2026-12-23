import type { Served } from "./serve.ts";

const MAX_COMMAND = 8 * 1024;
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
  /** Mid-job search of past runs, notes, lessons and skills; not in a practice run. */
  search?(query: string): Promise<string> | string;
  /** One of his tool servers, when this run may see it. */
  server?(name: string): Served | null;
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
const SEARCH_TOOL = {
  name: "search",
  description: "Search his past runs, project notes, lessons and skills for what fits the job. Give a few plain words; you get up to three results and where their text is. Use it mid-job when the job needs something you do not have.",
  inputSchema: { type: "object", properties: { query: { type: "string", description: "A few plain words about what you need" } }, required: ["query"] },
};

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
  if (name === "search" && tools.search && typeof args?.query === "string" && args.query.trim()) return { text: await tools.search(plain(args.query, 300)) };
  return { text: "Unknown tool or arguments.", isError: true };
}

/** Stolos's own tools as the agent sees them: the only way from inside the box to him. */
export const ownTools = (tools: DoorTools): Served => ({
  name: "stolos",
  tools: [...TOOLS, ...(tools.search ? [SEARCH_TOOL] : []), ...(tools.note ? [NOTE_TOOL] : [])],
  call: async (name, args) => {
    const { text, isError } = await call(tools, name, args);
    return { content: [{ type: "text", text }], isError: Boolean(isError) };
  },
});
