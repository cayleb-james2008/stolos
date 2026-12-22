// The pictures tools sent back, kept so that he sees on the screen what the agent saw. Each run has a folder of them.
import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDir, writePrivateFileSync } from "../util.ts";
import type { Answer } from "../tool-servers/line.ts";

const TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
/** A day of looking at pages leaves hundreds behind; the oldest go. */
const KEEP = 400;
const MAX = 12 * 1024 * 1024;

const folderOf = (data: string, run: string): string => path.join(data, "pictures", run);

/** Saves the pictures of one answer and returns their names. */
export function keepPictures(data: string, run: string, content: any[], keep = KEEP): string[] {
  const names: string[] = [];
  for (const part of content) {
    const type = part?.type === "image" ? TYPES[part.mimeType] : undefined;
    if (!type || typeof part.data !== "string" || part.data.length > MAX) continue;
    const dir = folderOf(data, run);
    ensurePrivateDir(dir);
    const all = fs.readdirSync(dir).sort();
    for (const old of all.slice(0, Math.max(0, all.length + 1 - keep))) fs.rmSync(path.join(dir, old), { force: true });
    const last = Number.parseInt(all.at(-1) ?? "0", 10) || 0;
    const name = String(last + 1).padStart(6, "0") + "." + type;
    writePrivateFileSync(path.join(dir, name), Buffer.from(part.data, "base64"));
    names.push(name);
  }
  return names;
}

export function readPicture(data: string, run: string, name: string): { type: string; bytes: Buffer } | null {
  const end = /^\d{6,}\.(png|jpg|webp|gif)$/.exec(name)?.[1];
  const type = Object.keys(TYPES).find((key) => TYPES[key] === end);
  if (!type) return null;
  try {
    return { type, bytes: fs.readFileSync(path.join(folderOf(data, run), name)) };
  } catch {
    return null;
  }
}

/** Saves the pictures of one answer and tells the screen their names. */
export function announcePictures(emit: (type: string, data: Record<string, unknown>) => void, data: string, run: string, server: string, tool: string, answer: Answer): void {
  const names = keepPictures(data, run, answer.content);
  if (names.length) emit("tool.pictures", { server, tool, names });
}

export const forgetPictures = (data: string, run: string): void => fs.rmSync(folderOf(data, run), { recursive: true, force: true });
