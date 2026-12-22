// Where his own Claude Code is. Stolos starts that program as it is: it has no copy of its own, and signing in and out
// stays between him and Claude Code.
import { closeSync, existsSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";

/** A script named `claude` may do anything first and cannot run in the box; only the program itself counts. */
function isProgram(file: string): boolean {
  const start = Buffer.alloc(4);
  const fd = openSync(file, "r");
  try {
    readSync(fd, start, 0, 4, 0);
  } finally {
    closeSync(fd);
  }
  return start.equals(Buffer.from("\x7fELF", "latin1"));
}

export function findClaude(): string | null {
  // Tests put a stand-in here, which is a script.
  const given = process.env.STOLOS_CLAUDE;
  if (given !== undefined) return existsSync(given) ? given : null;
  const home = homedir();
  const versions = join(home, ".local/share/claude/versions");
  const places = [
    ...(process.env.PATH ?? "").split(delimiter).filter(Boolean).map((dir) => join(dir, "claude")),
    join(home, ".local/bin/claude"),
    join(home, ".local/share/mise/installs/claude/latest/claude"),
    ...(existsSync(versions) ? readdirSync(versions).sort((a, b) => b.localeCompare(a, "en", { numeric: true })).map((name) => join(versions, name)) : []),
  ];
  for (const place of places) {
    try {
      const real = realpathSync(place);
      if (isProgram(real)) return real;
    } catch {
      // not there, or a folder
    }
  }
  return null;
}

/** His environment without anything that would send Claude elsewhere: an API key in it would be billed by use. */
export const plainEnv = (): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ANTHROPIC|CLAUDE)/.test(name)));

/** The folder his Claude Code keeps its sign-in in. */
export const claudeHome = (): string => process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");