import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  INDEX_FILE,
  LESSON_INDEX_MAX_CHARS,
  LESSON_INDEX_MAX_LINE_CHARS,
  LESSON_INDEX_MAX_LINES,
  LESSONS_FILE,
  isRecord,
  lessonError,
  validRecord,
  type LessonFile,
  type LessonRecord,
  type LessonSummary,
} from "./lessons-model.ts";
import { resolveVaultPath, validateConfiguredVaultPath } from "./method.ts";
import type { Store } from "./store.ts";
import { isSecretWorkspacePath, oneLine, openReadFileNoFollow, uid, writePrivateFileSync } from "./util.ts";

export type LessonStore = Pick<Store, "getVaultPath">;

export function lessonVaultDir(store: LessonStore, opts: { env?: NodeJS.ProcessEnv; home?: string } = {}): string {
  const home = opts.home ?? os.homedir();
  const selection = resolveVaultPath(store.getVaultPath(), opts.env ?? process.env, home);
  const origin = selection.source === "env" ? "FLEET_IDE_VAULT" : selection.source === "setting" ? "Vault setting" : "Vault path";
  const resolved = validateConfiguredVaultPath(selection.path, origin, home);
  try {
    if (!fs.statSync(resolved).isDirectory()) throw new Error("not a folder");
    return fs.realpathSync(resolved);
  } catch {
    throw lessonError(origin + " does not exist or is not a folder: " + resolved);
  }
}

/** The default vault is optional for read-only listing: a fresh install with no vault shows an empty inbox. */
export function optionalLessonVaultDir(store: LessonStore, opts: { env?: NodeJS.ProcessEnv; home?: string } = {}): string | null {
  const home = opts.home ?? os.homedir();
  const selection = resolveVaultPath(store.getVaultPath(), opts.env ?? process.env, home);
  if (selection.source !== "default") return lessonVaultDir(store, opts);
  const resolved = validateConfiguredVaultPath(selection.path, "Vault path", home);
  try {
    if (!fs.statSync(resolved).isDirectory()) return null;
    return fs.realpathSync(resolved);
  } catch {
    return null;
  }
}

function readVaultFile(vault: string, name: string): Buffer | null {
  const file = path.join(vault, name);
  if (isSecretWorkspacePath(vault, file)) throw lessonError("Unsafe vault file: " + name);
  try {
    const { fd, stat } = openReadFileNoFollow(file);
    try {
      if (stat.size > 8 * 1024 * 1024) throw lessonError("Vault file is too large: " + name);
      return fs.readFileSync(fd);
    } finally {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close failure
      }
    }
  } catch (err) {
    const e = err as NodeJS.ErrnoException & { status?: number };
    if (e.status) throw e;
    if (e.code === "ENOENT") return null;
    if (e.code === "ELOOP" || /Symbolic link|Not a regular file/.test(String(e.message))) {
      throw lessonError("Unsafe vault file: " + name);
    }
    throw lessonError("Cannot read vault file " + name + ": " + String(e.message || e));
  }
}

export function readLessonFile(vault: string): LessonFile {
  const raw = readVaultFile(vault, LESSONS_FILE);
  if (!raw) return { version: 1, lessons: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw lessonError("Lesson store is corrupt: lessons.json is not valid JSON; no files were changed");
  }
  if (!isRecord(parsed) || parsed.version !== 1 || !Array.isArray(parsed.lessons) || !parsed.lessons.every(validRecord)) {
    throw lessonError("Lesson store is corrupt: lessons.json has an invalid shape; no files were changed");
  }
  return { version: 1, lessons: parsed.lessons };
}

function indexLine(lesson: LessonRecord): string {
  const prefix = "- [" + lesson.kind + "] " + lesson.id + ": ";
  const summary = oneLine(lesson.summary, Math.max(1, LESSON_INDEX_MAX_LINE_CHARS - prefix.length));
  return (prefix + summary).slice(0, LESSON_INDEX_MAX_LINE_CHARS);
}

/** One line per accepted lesson, hard cap 50 lines and 8,000 characters (~2,000 tokens). */
export function renderLessonIndex(lessons: LessonRecord[]): string {
  const accepted = lessons.filter((l) => l.status === "accepted");
  if (accepted.length > LESSON_INDEX_MAX_LINES) {
    throw lessonError(
      "lessons.index.md is at its " + LESSON_INDEX_MAX_LINES + "-line cap; reject or resolve an accepted lesson before accepting another",
      409,
    );
  }
  const lines = accepted.map(indexLine);
  if (lines.reduce((total, line) => total + line.length, 0) > LESSON_INDEX_MAX_CHARS) {
    throw lessonError("lessons.index.md is over its 2,000-token budget; shorten the accepted lessons", 409);
  }
  return lines.length ? lines.join("\n") + "\n" : "";
}

function writeFilesAtomically(vault: string, files: Array<{ name: string; content: string }>): void {
  const targets = files.map((f) => ({ ...f, file: path.join(vault, f.name) }));
  for (const t of targets) {
    if (isSecretWorkspacePath(vault, t.file)) throw lessonError("Unsafe vault file: " + t.name);
    try {
      if (fs.lstatSync(t.file).isSymbolicLink()) throw lessonError("Unsafe vault file: " + t.name);
    } catch (err) {
      if ((err as { status?: number }).status) throw err;
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw lessonError("Cannot write vault file " + t.name);
    }
  }
  const previous = new Map<string, Buffer | null>();
  for (const t of targets) {
    try {
      previous.set(t.file, fs.readFileSync(t.file));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw lessonError("Cannot read vault file " + t.name + " before write");
      previous.set(t.file, null);
    }
  }
  const staged: Array<{ file: string; tmp: string }> = [];
  try {
    for (const t of targets) {
      const tmp = t.file + ".tmp-" + uid("w").replace(/[^A-Za-z0-9_-]/g, "");
      writePrivateFileSync(tmp, t.content);
      staged.push({ file: t.file, tmp });
    }
    for (const s of staged) fs.renameSync(s.tmp, s.file);
  } catch (err) {
    for (const s of staged) {
      try {
        if (fs.existsSync(s.tmp)) fs.unlinkSync(s.tmp);
      } catch {
        // ignore cleanup failure
      }
    }
    for (const t of targets) {
      const old = previous.get(t.file);
      try {
        if (old === null) {
          if (fs.existsSync(t.file)) fs.unlinkSync(t.file);
        } else if (old !== undefined) {
          writePrivateFileSync(t.file, old);
        }
      } catch {
        // best effort rollback
      }
    }
    throw lessonError("Cannot write lesson files: " + String((err as Error).message || err));
  }
}

export function writeLessonFile(vault: string, data: LessonFile): void {
  const index = renderLessonIndex(data.lessons);
  const json = JSON.stringify({ version: 1, lessons: data.lessons }, null, 2) + "\n";
  writeFilesAtomically(vault, [
    { name: LESSONS_FILE, content: json },
    { name: INDEX_FILE, content: index },
  ]);
}

export function summarize(record: LessonRecord): LessonSummary {
  const { body: _body, ...summary } = record;
  return summary;
}
