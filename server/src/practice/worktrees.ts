// The other checkouts of a project may hold the corrected work, so a practice box does not show them.
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { inside } from "../box-git.ts";

/** The project and every checkout of its repository, the main one included. Parents come first and cover theirs. */
export function checkouts(project: string): string[] {
  const found = [project];
  try {
    const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_OPTIONAL_LOCKS: "0" };
    const out = execFileSync("git", ["-c", "core.fsmonitor=false", "worktree", "list", "--porcelain"], { cwd: project, env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 5000 });
    for (const line of out.split("\n")) if (line.startsWith("worktree ")) found.push(line.slice("worktree ".length));
  } catch {
    // no git here: the project itself is what there is to hide
  }
  const kept: string[] = [];
  for (const folder of found.sort((a, b) => a.length - b.length)) {
    // A home folder under git would hide the whole box.
    if (!inside(homedir(), folder) && !kept.some((parent) => inside(folder, parent))) kept.push(folder);
  }
  return kept;
}
