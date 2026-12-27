import type { Served } from "./serve.ts";
import { CODEMODE_TOOLS, CodeModeGateway, type IndexedTool } from "../tool-servers/codemode.ts";
import type { Answer, Tool } from "../tool-servers/line.ts";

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
  /** Search-Before-Building OSS & MCP registry scout with SPDX/security vetting. */
  ossScout?(args: { action?: string; query?: string; target?: string; limit?: number }): Promise<string>;
  /** One of his tool servers, when this run may see it (`__codemode` returns the aggregated Code-Mode bridge). */
  server?(name: string): Served | null;
  /** Optional explicit Code-Mode gateway (used by tests or direct callers). */
  codemode?: { gateway: CodeModeGateway; invoke?: (server: string, tool: string, args: unknown, left: AbortSignal) => Promise<Answer> };
  /** Set false to disable Code-Mode collapsing on this door. */
  codeMode?: boolean;
};

/** The 4 direct core box primitives (always loaded on Turn 1). */
export const CORE_DOOR_TOOLS: Tool[] = [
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

const SEARCH_TOOL: Tool = {
  name: "search",
  description: "Search his past runs, project notes, lessons and skills for what fits the job. Give a few plain words; you get up to three results and where their text is.",
  inputSchema: { type: "object", properties: { query: { type: "string", description: "A few plain words about what you need" } }, required: ["query"] },
};

const NOTE_TOOL: Tool = {
  name: "note",
  description: "Write one line into his note on this project, for the next agent: a decision he made, a trap you hit, or what is left to do. Not what you changed.",
  inputSchema: { type: "object", properties: { text: { type: "string", description: "One plain line, at most 400 characters" } }, required: ["text"] },
};

const OSS_SCOUT_TOOL: Tool = {
  name: "oss_scout",
  description: "Search GitHub OSS baselines and the official MCP registry, or vet a local candidate repo's SPDX license (MIT/Apache-2.0) and security before building custom infrastructure.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["search", "mcp", "vet"], description: "search (GitHub+MCP), mcp (MCP registry), or vet (local dir license+security scan)" },
      query: { type: "string", description: "Capability keywords for search/mcp" },
      target: { type: "string", description: "Local directory path for action='vet'" },
      limit: { type: "integer", description: "Max results (default 5)" },
    },
  },
};

const MAX_SHOW = 40_000;
const plain = (text: unknown, max: number): string => (typeof text === "string" || typeof text === "number" ? String(text).replace(HIDDEN, "").trim().slice(0, max) : "");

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

function unshowable(command: unknown): string | null {
  if (typeof command !== "string" || !command.trim() || Buffer.byteLength(command) > MAX_COMMAND) return "The command must be a non-empty string under 8 KB.";
  if (command.search(HIDDEN) >= 0) return "Not shown to him: the command holds invisible or control characters. Write it in plain characters, with newlines and tabs only.";
  return null;
}

async function callOwn(tools: DoorTools, name: string, args: any): Promise<{ text: string; isError?: boolean }> {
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
  if (name === "oss_scout" && tools.ossScout) return { text: await tools.ossScout(args ?? {}) };
  return { text: "Unknown tool or arguments.", isError: true };
}

function buildGateway(tools: DoorTools, bridge: Served | null): CodeModeGateway {
  if (tools.codemode) return tools.codemode.gateway;
  const external = (Array.isArray(bridge?.tools) ? bridge.tools : []) as IndexedTool[];
  const ownExtras: Tool[] = [
    ...CORE_DOOR_TOOLS,
    ...(tools.search ? [SEARCH_TOOL] : []),
    ...(tools.note ? [NOTE_TOOL] : []),
    ...(tools.ossScout ? [OSS_SCOUT_TOOL] : []),
  ];
  const entries: IndexedTool[] = [
    ...external,
    ...ownExtras.map((t) => ({
      fullName: `mcp_stolos_${t.name}`,
      server: "stolos",
      name: t.name,
      description: String(t.description ?? ""),
      inputSchema: (t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object", properties: {} }) as Record<string, unknown>,
    })),
  ];
  return new CodeModeGateway(entries);
}

/** Stolos's 4+2 Hybrid Code-Mode Door: 4 direct core box primitives + 2 Code-Mode gateway tools (when bridge active). */
export const ownTools = (tools: DoorTools): Served => {
  const bridge = tools.codeMode === false ? null : (tools.server?.("__codemode") ?? null);
  const useCodeMode = tools.codeMode !== false && Boolean(tools.codemode || bridge);
  const gateway = useCodeMode ? buildGateway(tools, bridge) : null;
  const exposed: Tool[] = useCodeMode
    ? [...CORE_DOOR_TOOLS, ...CODEMODE_TOOLS]
    : [...CORE_DOOR_TOOLS, ...(tools.search ? [SEARCH_TOOL] : []), ...(tools.note ? [NOTE_TOOL] : [])];

  return {
    name: "stolos",
    tools: exposed,
    call: async (name, args, left) => {
      if (gateway && name === "tools_search") {
        const hits = gateway.search(String(args?.query ?? ""), {
          server: typeof args?.server === "string" ? args.server : undefined,
          limit: typeof args?.limit === "number" ? args.limit : undefined,
        });
        return { content: [{ type: "text", text: JSON.stringify({ totalIndexed: gateway.size, hits }, null, 2) }] };
      }
      if (gateway && name === "tools_run") {
        return gateway.run(
          args ?? {},
          async (server, tool, toolArgs, signal) => {
            if (server === "stolos") {
              const { text, isError } = await callOwn(tools, tool, toolArgs);
              return { content: [{ type: "text", text }], isError: Boolean(isError) };
            }
            if (tools.codemode?.invoke) return tools.codemode.invoke(server, tool, toolArgs, signal);
            if (bridge) return bridge.call(server + ":" + tool, toolArgs, signal) as Promise<Answer>;
            return { content: [{ type: "text", text: `Server "${server}" is not connected.` }], isError: true };
          },
          left,
        );
      }
      const { text, isError } = await callOwn(tools, name, args);
      return { content: [{ type: "text", text }], isError: Boolean(isError) };
    },
  };
};
