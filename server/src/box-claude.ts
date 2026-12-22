// What a box with his own Claude Code in it sees of his Claude folder: the sign-in, and nothing else that is there when it
// starts. What another program puts there later is refused by the rules in claude/folder.ts.
// Claude Code renews the sign-in itself, with a lock and a new file beside the old one, so the folder has to be the
// real one and writable. The commands Claude runs see none of it: claude/folder.ts puts each in a box of its own.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export type ClaudeFolders = {
  /** His Claude folder, where the sign-in is. */
  login: string;
  /** What Claude keeps for this run: written by it, apart from `FIXED`. */
  config: string;
};

/** Written by Stolos before each start. Claude reads them and cannot change them. */
export const FIXED = ["settings.json", "CLAUDE.md", "skills", "agents"];

export function claudeMounts({ login, config }: ClaudeFolders): string[] {
  const args = ["--bind", login, login];
  for (const entry of readdirSync(login, { withFileTypes: true })) {
    // The sign-in and its lock start with a dot. Nothing can be mounted on a link, and what it leads to is hidden itself.
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const path = join(login, entry.name);
    if (entry.isDirectory()) args.push("--tmpfs", path, "--remount-ro", path);
    // One that vanished in the meantime would be made anew on his disk, so passing files are left alone.
    else if (!/\.(?:tmp|lock)\b/.test(entry.name) && existsSync(path)) args.push("--ro-bind", "/dev/null", path);
  }
  args.push("--bind", config, config);
  for (const name of FIXED) args.push("--ro-bind-try", join(config, name), join(config, name));
  return args;
}