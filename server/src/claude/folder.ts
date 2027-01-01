// What his Claude Code gets on disk for one run. It has a config folder of its own: nothing of a run lands among his own
// sessions, and nothing he set up for himself there (hooks, plugins, permissions) works in here.
import { chmodSync, closeSync, copyFileSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import { boxEnv, which } from "../box.ts";
import { claudeBuilder } from "../run/helper-models.ts";
import { PROFILES } from "../run/prompt.ts";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import { claudeHome } from "./program.ts";
import { giveSkills } from "./skills.ts";

/** The size at which a conversation is summed up. Left to itself Claude Code would let it grow to a million tokens, and
 *  every step of his plan would pay for all of them. */
export const WINDOW = 400_000;

export type ClaudeFolder = {
  /** Everything of this run. */
  own: string;
  /** What Claude Code writes: the conversation, long outputs. */
  config: string;
  /** What Stolos gives it to start with; read-only in the box. */
  run: string;
  /** His own Claude folder. Only the sign-in in it is used, and only by Claude Code. */
  login: string;
};

const root = (dataDir: string) => join(dataDir, "claude");

export function folderOf(dataDir: string, runId: string): ClaudeFolder {
  const own = join(root(dataDir), runId);
  const login = claudeHome();
  return { own, config: join(own, "config"), run: join(own, "run"), login: existsSync(login) ? realpathSync(login) : login };
}

export const forgetFolder = (dataDir: string, runId: string): void => rmSync(folderOf(dataDir, runId).own, { recursive: true, force: true });

/** Drops the folders of runs that are gone. */
export function sweepFolders(dataDir: string, known: (runId: string) => boolean): void {
  if (!existsSync(root(dataDir))) return;
  for (const name of readdirSync(root(dataDir))) if (!known(name)) forgetFolder(dataDir, name);
}

/** Whether Claude Code still has this conversation. */
export function hasTalk({ config }: ClaudeFolder, sessionId: string): boolean {
  const projects = join(config, "projects");
  return existsSync(projects) && readdirSync(projects).some((name) => existsSync(join(projects, name, sessionId + ".jsonl")));
}

/** What a helper was called when it began, by Claude Code's number for it. */
export function helperCalled({ config }: ClaudeFolder, id: string): string | undefined {
  const projects = join(config, "projects");
  try {
    const file = readdirSync(projects, { recursive: true, encoding: "utf8" }).find((name) => basename(name) === "agent-" + id + ".meta.json");
    const name = file && JSON.parse(readFileSync(join(projects, file), "utf8")).description;
    return typeof name === "string" && name ? name : undefined;
  } catch {
    return undefined;
  }
}

const TAIL = 64 * 1024;

/** The end of an output that Claude Code found too long to send along and put in a file of its own. */
export function longOutput({ config }: ClaudeFolder, file: string): string | undefined {
  if (!resolve(file).startsWith(join(config, "projects") + sep)) return undefined;
  try {
    const fd = openSync(file, "r");
    try {
      const { size } = fstatSync(fd);
      const buf = Buffer.alloc(Math.min(size, TAIL));
      readSync(fd, buf, 0, buf.length, size - buf.length);
      return buf.toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return undefined;
  }
}

const quote = (text: string) => "'" + text.replaceAll("'", "'\\''") + "'";

/** Every command Claude runs goes through this. In the box that is one more box around the command: there his Claude
 *  folder is empty and Claude's own environment, with the run's token in it, does not exist. Outside, the command only
 *  loses what Stolos set for Claude. */
function wrapper(folder: ClaudeFolder, boxed: boolean, own: string[]): string {
  const { login, config } = folder;
  const bash = which("bash") ?? "/bin/bash";
  const shown = (path: string) => ["--ro-bind-try", path, path];
  const words = boxed
    ? [
        which("bwrap")!, "--dev-bind", "/", "/",
        "--tmpfs", login, ...shown(join(login, "skills")), "--remount-ro", login,
        "--tmpfs", folder.own, ...shown(join(config, "projects")), ...shown(join(config, "skills")), "--remount-ro", folder.own,
        "--clearenv", ...Object.entries(boxEnv()).flatMap(([name, value]) => ["--setenv", name, value]),
        "--", bash, "-c",
      ]
    : ["/usr/bin/env", ...own.flatMap((name) => ["-u", name]), bash, "-c"];
  return "#!/bin/sh\nexec " + words.map(quote).join(" ") + ' "$1"\n';
}

const SKILLS = "skills";
/** Patterns for every name but `skills` that begins as those of his Claude programs do, letter by letter: what they put into
 *  that folder while a run is open is covered by nothing else. A rule cannot make an exception, and [!s] is "! or s" to
 *  Claude Code. */
const NOT_SKILLS = [...[...SKILLS].flatMap((letter, at) => [SKILLS.slice(0, at), SKILLS.slice(0, at) + "[" + "abcdefghijklmnopqrstuvwxyz0123456789._-".replace(letter, "") + "]*"]).slice(1), SKILLS + "?*"];

/** What a run may do is decided by Stolos, so all that Claude Code would add of its own is off: the hooks and inline
 *  commands of skills too, which would run beside the wrapper. */
function settings({ login, own }: ClaudeFolder, servers: string[]): string {
  return JSON.stringify({
    syncClaudeAiSkills: false,
    syncClaudeAiPlugins: false,
    disableAllHooks: true,
    disableSkillShellExecution: true,
    attribution: { commit: "", pr: "" },
    // A run stays as long as he keeps it.
    cleanupPeriodDays: 36_500,
    autoCompactWindow: WINDOW,
    permissions: {
      allow: ["Read(//**)", "Glob", "Grep", "WebSearch", "WebFetch", "Skill", "mcp__stolos", ...servers.map((name) => "mcp__" + name)],
      deny: [".*", ...NOT_SKILLS].map((name) => `Read(/${login}/${name})`).concat(`Edit(/${login}/**)`, `Edit(/${own}/**)`),
    },
  });
}


export function fillFolder(folder: ClaudeFolder, given: { chat?: string; boxed: boolean; ask: boolean; rules: string | null; skills: Map<string, string>; prompt: string; env: string[]; servers?: string[] }): void {
  const { config, run } = folder;
  for (const dir of [folder.own, config, run]) ensurePrivateDir(dir);
  // Made anew each time: a skill or role he dropped is gone here too.
  for (const name of ["skills", "agents"]) {
    rmSync(join(config, name), { recursive: true, force: true });
    ensurePrivateDir(join(config, name));
  }
  giveSkills(join(config, "skills"), given.skills, given.ask);
  const model: Record<string, string> = { scout: "haiku", builder: claudeBuilder(given.chat ?? ""), reviewer: "inherit" };
  for (const [name, { description, tools, prompt }] of Object.entries(PROFILES)) {
    // The plan and the note belong to the main agent. Read-only roles get Read, Glob and Grep, never Edit/Write/Bash.
    const may = tools ? "tools: Read, Glob, Grep" : "disallowedTools: mcp__stolos__plan, mcp__stolos__note";
    writePrivateFileSync(join(config, "agents", name + ".md"), `---\nname: ${name}\ndescription: ${description}\nmodel: ${model[name]}\n${may}\n---\n${prompt}\n`);
  }
  // A copy: nothing can be mounted on a link.
  const rules = join(config, "CLAUDE.md");
  rmSync(rules, { force: true });
  if (given.rules) copyFileSync(given.rules, rules);
  else writePrivateFileSync(rules, "");
  writePrivateFileSync(join(config, "settings.json"), settings(folder, given.servers ?? []));
  writePrivateFileSync(join(run, "prompt.md"), given.prompt);
  writePrivateFileSync(join(run, "shell"), wrapper(folder, given.boxed, given.env));
  chmodSync(join(run, "shell"), 0o700);
}
