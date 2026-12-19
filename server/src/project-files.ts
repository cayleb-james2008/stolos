import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, resolveWithin } from "./util.ts";

const MAX_FILE_PREVIEW = 512 * 1024;
const MAX_DIR_ENTRIES = 1000;

export function projectRelative(root: string, abs: string): string {
  const rel = path.relative(root, abs);
  return rel === "." ? "" : rel.split(path.sep).join("/");
}

export function hasHiddenSegment(rel: string): boolean {
  return rel.split("/").some((seg) => seg.length > 0 && seg.startsWith("."));
}

export function requestedHasHiddenSegment(projectRoot: string, requested: string): boolean {
  if (!requested) return false;
  const raw = path.isAbsolute(requested) ? path.relative(projectRoot, requested) : requested;
  return raw.split(/[\\/]/).some((seg) => seg.startsWith(".") && seg !== "." && seg !== "..");
}

export function listProjectFolder(root: string, abs: string) {
  const rel = projectRelative(root, abs);
  const entries: Array<{ name: string; path: string; kind: "dir" | "file"; size?: number }> = [];
  // Name-sort first, then stop after MAX+1 visible entries: resolving/stat-ing every entry in a
  // huge folder (tens of thousands) would block the event loop for seconds before the cap applies.
  const dirents = fs
    .readdirSync(abs, { withFileTypes: true })
    .filter((e) => !e.name.startsWith("."))
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const e of dirents) {
    if (entries.length > MAX_DIR_ENTRIES) break;
    const entryRel = rel ? rel + "/" + e.name : e.name;
    const target = resolveWithin(root, entryRel);
    if (!target) continue;
    if (hasHiddenSegment(projectRelative(root, target))) continue;
    if (isSecretWorkspacePath(root, target) || isSecretWorkspacePath(root, path.resolve(root, entryRel))) continue;
    if (e.isDirectory()) {
      entries.push({ name: e.name, path: entryRel, kind: "dir" });
      continue;
    }
    if (e.isFile()) {
      let size: number;
      try {
        size = fs.statSync(target).size;
      } catch {
        continue;
      }
      entries.push({ name: e.name, path: entryRel, kind: "file", size });
      continue;
    }
    // Symlink or special file: stat the resolved target to classify it.
    let st: fs.Stats;
    try {
      st = fs.statSync(target);
    } catch {
      continue;
    }
    if (st.isDirectory()) entries.push({ name: e.name, path: entryRel, kind: "dir" });
    else if (st.isFile()) entries.push({ name: e.name, path: entryRel, kind: "file", size: st.size });
  }
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const parentRel = rel ? path.posix.dirname(rel) : "";
  return {
    path: rel,
    name: rel ? path.basename(abs) : path.basename(root),
    parent: rel ? (parentRel === "." ? "" : parentRel) : null,
    entries: entries.slice(0, MAX_DIR_ENTRIES),
    truncated: entries.length > MAX_DIR_ENTRIES,
  };
}

export function readProjectFile(root: string, abs: string) {
  const st = fs.statSync(abs);
  if (!st.isFile()) throw Object.assign(new Error("Not a file"), { status: 400 });
  const size = st.size;
  const take = Math.min(size, MAX_FILE_PREVIEW);
  const buf = Buffer.alloc(take);
  const fd = fs.openSync(abs, "r");
  let read = 0;
  try {
    while (read < take) {
      const n = fs.readSync(fd, buf, read, take - read, read);
      if (n <= 0) break;
      read += n;
    }
  } finally {
    fs.closeSync(fd);
  }
  const data = buf.subarray(0, read);
  const truncated = size > read;
  let binary = data.includes(0);
  let content: string | null = null;
  if (!binary) {
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(data, { stream: truncated });
    } catch {
      binary = true;
    }
  }
  return {
    path: projectRelative(root, abs),
    size,
    binary,
    truncated,
    content: binary ? null : content,
  };
}
