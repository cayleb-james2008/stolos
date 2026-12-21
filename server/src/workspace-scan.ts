import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath } from "./util.ts";

export const WORKSPACE_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const WORKSPACE_MAX_TOTAL_BYTES = 64 * 1024 * 1024;
export const WORKSPACE_MAX_FILES = 2000;

export const SKIP_WORKSPACE_DIRS = new Set([".git", "node_modules"]);

export type WorkspaceScanFile = {
  rel: string;
  abs: string;
  stat: fs.Stats;
};

export type WorkspaceScan = {
  root: string;
  files: WorkspaceScanFile[];
  dirs: Set<string>;
  truncated: boolean;
};

/** Resolve a project path to the real workspace root, or null when it is not a directory. */
export function realWorkspaceRoot(projectPath: string): string | null {
  try {
    if (!projectPath || !fs.statSync(projectPath).isDirectory()) return null;
    return fs.realpathSync(projectPath);
  } catch {
    return null;
  }
}

/** The shared size limit check for workspace scans: per-file first, then total stored bytes. */
export function workspaceLimit(size: number, storedBytes: number): "file" | "total" | null {
  if (size > WORKSPACE_MAX_FILE_BYTES) return "file";
  if (storedBytes + size > WORKSPACE_MAX_TOTAL_BYTES) return "total";
  return null;
}

/** Walk a workspace once, applying the shared visibility rules for undo and shell snapshots. */
export function scanWorkspaceRoot(root: string): WorkspaceScan {
  const files: WorkspaceScanFile[] = [];
  const dirs = new Set<string>();
  let truncated = false;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return;
    }
    for (const entry of entries) {
      if (truncated) return;
      const abs = path.join(dir, entry.name);
      if (isSecretWorkspacePath(root, abs)) continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (SKIP_WORKSPACE_DIRS.has(entry.name)) continue;
        dirs.add(path.relative(root, abs));
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      if (files.length >= WORKSPACE_MAX_FILES) {
        truncated = true;
        return;
      }
      let stat: fs.Stats;
      try {
        stat = fs.lstatSync(abs);
      } catch {
        continue;
      }
      if (!stat.isFile()) continue;
      files.push({ rel: path.relative(root, abs), abs, stat });
    }
  };
  walk(root);
  return { root, files, dirs, truncated };
}

/** Scan a project directory, returning null when it cannot be resolved. */
export function scanWorkspacePath(projectPath: string): WorkspaceScan | null {
  const root = realWorkspaceRoot(projectPath);
  return root ? scanWorkspaceRoot(root) : null;
}
