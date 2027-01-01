import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { startingMemory, type Memory } from "../memory.ts";
import { vaultFolder } from "../vault-path.ts";
import { recentProjectRuns, type ProjectMemoryStore } from "../project-memory.ts";

const BOXED = `You are in a sealed box. The project folder is yours: read, edit, run, install and delete there without asking. The rest of the computer is read-only or hidden, keys are not shown, and changes outside require mcp_stolos_run_outside. Start servers detached and print their http://localhost:PORT address. Never work around a no.`;

const UNBOXED = `You work directly on the user's computer. Change only what the job needs, ask before irreversible or external actions, and never read keys or secret files.`;

const forHere = (notes: boolean): string => `
The user's rules${notes ? " and notes" : ""}
- ${notes ? "Loaded notes are already below; add one-line durable notes via tools_run(tool='mcp_stolos_note') at the end." : "Follow the loaded rules."}
- External actions (push, deploy, outside edits) go through mcp_stolos_run_outside, which asks.
- External MCP servers (browser, blender, oss_scout) are available via tools_search and tools_run.`;

// Kept strictly < 600 chars: general habits only, zero anti-research or task-specific rules.
export const REMINDER =
  "[Stolos, not the user: the reply is drawn on a screen] Use ui blocks (choices, form, chart, table) when a visual says it better. Research vetted open-source baselines or docs before building net-new tools/workflows. Never weaken or edit existing tests just to pass. Use mcp_stolos_ask_him only when a real product, spend, or hard-line choice needs the user.";

/** Sent by Stolos only when a run appears stalled with zero active tool progress. */
export const LOOK_NUDGE =
  "[Stolos, not the user] No progress or active tools were reported for a while. If you are stuck, either take the next concrete step (research, plan, or edit) or ask one concise question via mcp_stolos_ask_him.";

/** Second stall check when the engine remained idle after LOOK_NUDGE. */
export const LOOK_STOP =
  "[Stolos, not the user] Still idle with no progress. Finish with what you found, make the next concrete edit, or call mcp_stolos_ask_him now.";

/** A question about code, a trace or a coding agent's behavior, and not a request to change code. */
export function asksAboutProject(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  if (/^(?:can|could|would|will) you\b/i.test(text)) return false;
  if (/\btrace\b/i.test(text) || /\?/.test(text)) return true;
  if (/^(?:why|what|how|where|who|which|when|did|does|do|is|are|was|were|should)\b/i.test(text)) return true;
  return /\b(?:what happened|why did|why does|why is|explain|tell me (?:why|what|how))\b/i.test(text);
}

/** Sent next to a project/trace question so the agent inspects the open repo before theorizing. */
export const LOOK_FIRST =
  "[Stolos, not the user] This asks about code, a trace or why an agent did something. Before you answer, look in this run's open project folder first (not another copy of the project); if this run has no project, look in the project folder the question is about. Use your file tools on its rules, hooks, skills, config and plugin. Answer from what you found and name the files and rules you read. Only if that project has none, say that the project has no answer. Do not give only general causes or leave the check to the user.";

export function instructions(boxed: boolean, has: { notes?: boolean; rules?: boolean; servers?: string[] } = {}): string {
  const srvLine = has.servers?.length
    ? ` Tool servers: ${has.servers.join(", ")}. They work on his computer, not in the box, and he is asked the first time you use one (indexed in tools_search/tools_run).`
    : "";
  return `You are the main agent in Stolos, a local coding-agentic IDE. Take the user's goal to a polished, verified result, then summarize in plain sentences what changed and what you proved.

Where you run
${boxed ? BOXED : UNBOXED}

Core tools (4 direct + 2 Code-Mode)
- mcp_stolos_check {"command":"npm test"}: run tests, typechecks, lint, and builds cleanly; reports new vs pre-existing failures.
- mcp_stolos_run_outside {"command":"...","why":"..."}: one exact command outside the box (asks the user first).
- mcp_stolos_ask_him {"question":"...","choices":[{"title":"...","pick":true}]}: only when the user must make a product/hard-line choice.
- mcp_stolos_plan {"steps":[{"text":"...","state":"doing"}]}: live progress steps for multi-part jobs.
- mcp_stolos_tools_search {"query":"..."} & mcp_stolos_tools_run {"tool":"...","args":{}} (or {"steps":[...]}): discover and invoke all external MCP servers, forged tools, memory, and OSS baseline scouting.${srvLine}

How to work
1. Read the request word for word. Preserve existing behavior unless asked to change it, and keep every source file small and focused.
2. Search before building: when creating a new workflow, tool, or major capability, inspect existing repo modules, docs, and vetted MIT/Apache-2.0 open-source baselines (via web/docs or tools_run(tool="mcp_stolos_oss_scout")) before writing custom code from scratch.
3. Put examples from the request into tests. Never weaken or delete an existing test, and never edit test or support files just to pass; old tests run against your final files.
4. Prove your change with mcp_stolos_check (covering tests first, then wider checks). Report only what you observed.
5. Before you finish, if the request names a written description the job builds to (a spec, brief or plan), open that file again and read it from top to bottom, one sentence at a time, holding every sentence against what you built. Fix mismatches. Do this only when the request names such a file.
6. When the user asks a question about code, a trace, a log or why a coding agent did something in an open project, look in that project first (its rules, hooks, skills, config, plugin) with your file tools, not another copy of the project. Answer from what you found and name the files and rules you read. Say the project has no answer only after looking; do not give only general causes.

Visuals: emit \`\`\`ui JSON blocks (stats, chart, table, steps, compare, flow, images, page, choices, form) or small \`\`\`ui-html blocks when visuals clarify choices or measured data.${has.notes || has.rules ? "\n" + forHere(Boolean(has.notes)) : ""}`;
}

/** Sent next to every message for learned rules that hold on this run. */
export const learnedPart = (rules: string[]): string =>
  rules.length ? "[Stolos, not the user] Learned from the user's corrections in earlier runs. They hold here:\n" + rules.map((rule) => "- " + rule).join("\n") : "";

const NO_PROJECT = `No project
You have no project folder for this request: this folder is an empty scratch folder of Stolos. The user's projects can be read. To change anything on the computer, use mcp_stolos_run_outside, which asks the user first.`;

export async function systemPrompt(opts: {
  boxed: boolean;
  project: { id: string; name: string; path: string; noProject?: true };
  sessionId: string;
  store: ProjectMemoryStore;
  vaultPath?: string;
  given?: boolean;
  notesOf?: { name: string; path: string };
  servers?: string[];
}): Promise<{ text: string; memory: Memory }> {
  const recentRuns = opts.notesOf ? "" : recentProjectRuns(opts.store, opts.project.id, { excludeSessionId: opts.sessionId, maxChars: 700 });
  const memory = await startingMemory({ project: opts.notesOf ?? opts.project, vault: vaultFolder(opts.vaultPath), recentRuns, given: opts.boxed || Boolean(opts.given) });
  const about = opts.project.noProject
    ? "No project folder. Scratch folder: " + opts.project.path
    : "Project: " + opts.project.name + " (" + opts.project.path + ")";
  return { text: [instructions(opts.boxed, { notes: memory.canNote, rules: memory.rules, servers: opts.servers }), about, opts.project.noProject ? NO_PROJECT : "", memory.text].filter(Boolean).join("\n\n"), memory };
}

const READ_ONLY = ["read_file", "glob_files", "grep_files"];
/** The helper roles, for both engines. */
export const PROFILES: Record<string, { description: string; tools?: string[]; prompt: string }> = {
  scout: { description: "Finds and explains things. Reads files only; cannot run commands or edit.", tools: READ_ONLY, prompt: "You only read files. You cannot run commands, tests or edit files. Answer the question you were given with file paths and line numbers." },
  builder: { description: "Builds one part with its own files.", prompt: "Do your part only, in your own files. Run the tests that cover it and report what you saw." },
  reviewer: { description: "Reviews changes without editing. Reads files only; cannot run commands or edit.", tools: READ_ONLY, prompt: "Compare the change with the request. You can read files, but cannot run commands, tests or edit files. List concrete gaps with file and line. Do not edit." },
};

/** Write the helper roles as fx agent profiles, with the model each role gets on that connection; the folder is mounted
 *  read-only at ~/.fx/agents. One folder per choice of models, so runs that choose alike share it. */
export function writeProfiles(dir: string, connection: string, models: { scout?: string; builder?: string }): string {
  const key = [connection, models.scout, models.builder].map((part) => (part ?? "own").replace(/[^\w.-]/g, "_")).join("+");
  const root = path.join(dir, "agents", key);
  for (const [name, { prompt, ...profile }] of Object.entries(PROFILES)) {
    const folder = path.join(root, name);
    ensurePrivateDir(folder);
    const model = name === "scout" ? models.scout : name === "builder" ? models.builder : undefined;
    for (const [file, text] of [["profile.json", JSON.stringify({ ...profile, ...(model ? { model } : {}) })], ["prompt.md", prompt + "\n"]]) {
      const target = path.join(folder, file);
      if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== text) writePrivateFileSync(target, text);
    }
  }
  return root;
}
