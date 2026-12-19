import path from "node:path";
import fs from "node:fs/promises";
import type { Dirent } from "node:fs";
import { isSecretWorkspacePath, resolveWithin } from "./util.ts";

export type SearchMatch = { path: string; line: number; text: string };
export type SearchResult = { query: string; results: SearchMatch[]; scanned: number; truncated: boolean };

const SKIP_DIRS = new Set([
  "node_modules", "dist", "build", ".next", "coverage", "target", ".venv", "venv", "out", "vendor",
]);

/** Case-insensitive text search inside the workspace (hidden/secret/binary/large targets and build dirs are skipped). */
export async function searchWorkspace(
  root: string,
  query: string,
  opts: { maxResults?: number; maxFiles?: number; maxEntries?: number; maxFileBytes?: number; maxMatchesPerFile?: number } = {},
): Promise<SearchResult> {
  const needle = String(query || "").trim().toLowerCase();
  const maxResults = opts.maxResults ?? 80;
  const maxFiles = opts.maxFiles ?? 1500;
  const maxEntries = opts.maxEntries ?? 20_000;
  const maxFileBytes = opts.maxFileBytes ?? 512 * 1024;
  const maxPerFile = opts.maxMatchesPerFile ?? 5;
  const results: SearchMatch[] = [];
  if (!needle) return { query: "", results, scanned: 0, truncated: false };
  const rootReal = await fs.realpath(root).catch(() => null);
  if (!rootReal) return { query: needle, results, scanned: 0, truncated: false };
  let scanned = 0;
  let filesSeen = 0;
  let entriesSeen = 0;
  let truncated = false;

  const skippedTarget = (resolved: string): boolean => {
    const rel = path.relative(rootReal, resolved);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return true;
    return rel.split(path.sep).some((seg) => seg.startsWith(".") || SKIP_DIRS.has(seg));
  };

  const visit = async (relDir: string): Promise<void> => {
    if (truncated) return;
    const absDir = resolveWithin(rootReal, relDir);
    if (!absDir) return;
    let entries: Dirent[];
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (truncated) return;
      entriesSeen++;
      if (entriesSeen > maxEntries) {
        truncated = true;
        return;
      }
      if (e.name.startsWith(".")) continue;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        await visit(relDir ? relDir + "/" + e.name : e.name);
        continue;
      }
      if (!e.isFile() && !e.isSymbolicLink()) continue;
      const rel = relDir ? relDir + "/" + e.name : e.name;
      const lexicalAbs = path.resolve(rootReal, rel);
      const abs = resolveWithin(rootReal, rel);
      if (!abs) continue;
      filesSeen++;
      if (filesSeen > maxFiles) {
        truncated = true;
        return;
      }
      if (isSecretWorkspacePath(rootReal, abs) || isSecretWorkspacePath(rootReal, lexicalAbs) || skippedTarget(abs)) continue;
      let st;
      try {
        st = await fs.stat(abs);
      } catch {
        continue;
      }
      if (!st.isFile() || st.size === 0 || st.size > maxFileBytes) continue;
      scanned++;
      let buf: Buffer;
      try {
        buf = await fs.readFile(abs);
      } catch {
        continue;
      }
      if (buf.includes(0)) continue;
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true }).decode(buf);
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      let local = 0;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.toLowerCase().includes(needle)) continue;
        if (local >= maxPerFile) {
          truncated = true;
          break;
        }
        if (results.length >= maxResults) {
          truncated = true;
          return;
        }
        results.push({ path: rel, line: i + 1, text: line.trim().slice(0, 240) });
        local++;
      }
    }
  };
  await visit("");
  return { query: needle, results, scanned, truncated };
}
