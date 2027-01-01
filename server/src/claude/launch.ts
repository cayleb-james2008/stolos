// Everything his Claude Code is started with for one run.
import path from "node:path";
import type { BoxSpec } from "../box.ts";
import { boxOf, controlOf, type EngineSetup } from "../run/launch.ts";
import { INSIDE_PORT } from "../run/listener.ts";
import type { Shared } from "../run/shared.ts";
import { ownRules } from "../memory.ts";
import { RUN_ENV } from "../run/run-children.ts";
import { ensurePrivateDir } from "../util.ts";
import { ClaudeEngine } from "./engine.ts";
import { fillFolder, folderOf } from "./folder.ts";
import { NOT_HERE } from "./account.ts";
import { findClaude, plainEnv } from "./program.ts";
import { forClaude, projectRules } from "./prompt.ts";

const TOOLS = "Bash,Read,Edit,Write,Glob,Grep,Agent,SendMessage,WebSearch,WebFetch,Skill,ToolSearch";
export const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];

const DAY_MS = String(24 * 3600_000);
const SETTINGS: Record<string, string> = {
  CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1",
  // Only the traffic the work needs, and the same tools at every start.
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_AUTOUPDATER: "1",
  ENABLE_TOOL_SEARCH: "true",
  // Stolos has its own ways for these.
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
  CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: "1",
  CLAUDE_CODE_DISABLE_CRON: "1",
  DISABLE_DOCTOR_COMMAND: "1",
  // Every message carries the list of his skills. He has many, and their names with a short line each are enough.
  SLASH_COMMAND_TOOL_CHAR_BUDGET: "12000",
  // Every command starts in the project's folder, as the checks do that are run again later.
  CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR: "1",
  BASH_MAX_TIMEOUT_MS: "3600000",
  // A question to him may wait for hours.
  MCP_TOOL_TIMEOUT: DAY_MS,
  CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0",
  CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
};

/** What Claude Code is started with. Outside the box a proxy of his network may not come between it and Stolos. */
export async function claudeEngine(shared: Shared, setup: EngineSetup): Promise<ClaudeEngine> {
  const { rec, project, boxed, skills, token, on, servers } = setup;
  const program = findClaude();
  if (!program) throw new Error(NOT_HERE);
  const port = await shared.listener.ready();
  const folder = folderOf(shared.store.dir, rec.id);
  const env: Record<string, string> = {
    ...SETTINGS,
    CLAUDE_CONFIG_DIR: folder.config,
    CLAUDE_SECURESTORAGE_CONFIG_DIR: folder.login,
    CLAUDE_CODE_SHELL_PREFIX: path.join(folder.run, "shell"),
    STOLOS_RUN_TOKEN: token,
    [RUN_ENV]: rec.id,
    ...(boxed ? { CLAUDE_CODE_TMPDIR: "/tmp" } : {}),
  };
  fillFolder(folder, {
    chat: rec.model ?? "",
    boxed,
    ask: setup.permission === "ask",
    rules: ownRules(),
    // Claude Code gets every skill Stolos found, including old folders fx no longer reads.
    skills: new Map([...skills.names, ...skills.legacy]),
    prompt: [forClaude(setup.prompt), projectRules(project)].filter(Boolean).join("\n\n"),
    // The run's name stays in a command's environment: a program it starts is found by it when the run ends.
    env: Object.keys(env).filter((name) => name !== RUN_ENV),
    servers,
  });
  // The token is named, not written: other programs can read a command line.
  const door = { type: "http", url: `http://127.0.0.1:${boxed ? INSIDE_PORT : port}/door/${rec.id}`, headers: { Authorization: "Bearer ${STOLOS_RUN_TOKEN}" } };
  const headers = door.headers;
  const mcpServers = {
    stolos: { ...door, alwaysLoad: true },
    ...Object.fromEntries(servers.map((name) => [name, { type: "http", url: door.url + "/" + name, headers }])),
  };
  const effort = CLAUDE_EFFORTS.includes(rec.effort ?? "") ? ["--effort", rec.effort!] : [];
  const args = [
    "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
    "--permission-prompt-tool", "stdio", "--permission-mode", setup.permission === "ask" ? "default" : "bypassPermissions",
    // Nothing from the project's own Claude settings: they can hold commands that run at once.
    "--setting-sources", "user", "--strict-mcp-config", "--mcp-config", JSON.stringify({ mcpServers }),
    "--tools", TOOLS, "--append-system-prompt-file", path.join(folder.run, "prompt.md"),
    "--thinking-display", "summarized", "--forward-subagent-text", "--model", rec.model!, ...effort,
  ];
  ensurePrivateDir(path.join(shared.store.dir, "c"));
  const box: BoxSpec | null = boxed
    ? {
        ...boxOf(shared, rec, project),
        claude: { login: folder.login, config: folder.config },
        hostPort: { inside: INSIDE_PORT, outside: port },
        control: controlOf(shared, rec.id),
        env,
        extraReadOnly: [{ from: program, to: program }, { from: folder.run, to: folder.run }, ...skills.mounts],
      }
    : null;
  return new ClaudeEngine({
    program,
    runId: rec.id,
    args,
    cwd: project,
    box,
    env: boxed ? process.env : { ...plainEnv(), ...env, NO_PROXY: [process.env.NO_PROXY ?? process.env.no_proxy, "127.0.0.1"].filter(Boolean).join(",") },
    folder,
    logFile: shared.store.fxLogPath(rec.id),
    unnamed: !rec.titleLocked && (rec.turns || 0) <= 1,
    onUpdate: on.update,
    onPermission: on.permission,
    onExit: on.exit,
    onSpent: () => shared.connections?.claude.spent(),
  });
}
