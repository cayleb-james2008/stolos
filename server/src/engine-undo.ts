import fs from "node:fs";
import path from "node:path";
import type { FleetEvent, GateResult, TurnUndoDirRec, TurnUndoFileRec, TurnUndoInfo, TurnUndoNotRestored, TurnUndoRec, TurnUndoResult } from "./types.ts";
import type { Store } from "./store.ts";
import type { TurnRuntime, TurnUndoBaseline, TurnUndoBaselineFile } from "./engine-types.ts";
import { baseName, splitShell, tokenizeSegment } from "./shell-parse.ts";
import { isSecretWorkspacePath, openNoFollowSync, openReadFileNoFollow, readBytesFromFd, sha256, uid } from "./util.ts";

const MAX_UNDO_FILE_BYTES = 2 * 1024 * 1024;
const MAX_UNDO_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_UNDO_FILES = 2000;
const SKIP_DIRS = new Set([".git", "node_modules"]);

export function undoReceiptLines(result: TurnUndoResult): string[] {
  const lines = ["undo status " + result.status];
  for (const p of result.restored) lines.push("undo restored " + encodeURIComponent(p));
  for (const item of result.notRestored) {
    lines.push("undo not_restored " + encodeURIComponent(item.path) + " " + encodeURIComponent(item.reason));
  }
  return lines;
}

export function appendUndoReceipt(receiptText: string, result: TurnUndoResult): string {
  if (/\nundo status /.test("\n" + receiptText)) return receiptText;
  const base = receiptText.replace(/\s+$/, "");
  return (base ? base + "\n" : "") + undoReceiptLines(result).join("\n") + "\n";
}

function realRootFor(projectPath: string): string | null {
  try {
    if (!projectPath || !fs.statSync(projectPath).isDirectory()) return null;
    return fs.realpathSync(projectPath);
  } catch {
    return null;
  }
}

function readRegular(abs: string, maxBytes: number): Buffer | null {
  try {
    const opened = openReadFileNoFollow(abs);
    try {
      if (opened.stat.size > maxBytes) return null;
      return readBytesFromFd(opened.fd, opened.stat.size);
    } finally {
      fs.closeSync(opened.fd);
    }
  } catch {
    return null;
  }
}

function scanWorkspace(root: string): { files: Map<string, TurnUndoBaselineFile>; dirs: Set<string>; truncated: boolean } {
  const out = new Map<string, TurnUndoBaselineFile>();
  const dirs = new Set<string>();
  let storedBytes = 0;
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
        if (SKIP_DIRS.has(entry.name)) continue;
        dirs.add(path.relative(root, abs));
        walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      if (out.size >= MAX_UNDO_FILES) {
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
      const rel = path.relative(root, abs);
      const file: TurnUndoBaselineFile = { size: stat.size, mtimeMs: stat.mtimeMs, mode: stat.mode & 0o777 };
      if (stat.size > MAX_UNDO_FILE_BYTES) {
        file.reason = "Larger than the 2 MB undo limit";
      } else if (storedBytes + stat.size > MAX_UNDO_TOTAL_BYTES) {
        file.reason = "Workspace is too large to snapshot for turn undo";
      } else {
        const bytes = readRegular(abs, MAX_UNDO_FILE_BYTES);
        if (bytes === null) file.reason = "The app could not read it before the turn";
        else {
          file.bytes = bytes;
          storedBytes += bytes.length;
        }
      }
      out.set(rel, file);
    }
  };
  walk(root);
  return { files: out, dirs, truncated };
}

/** Capture the workspace state before the turn can edit or run shell commands. */
export function beginTurnUndo(turn: TurnRuntime, projectPath: string): void {
  const root = realRootFor(projectPath);
  if (!root) return;
  try {
    const scanned = scanWorkspace(root);
    const baseline: TurnUndoBaseline = { root, files: scanned.files, dirs: scanned.dirs, truncated: scanned.truncated };
    turn.undoBaseline = baseline;
  } catch {
    // undo capture must never stop a turn from starting
  }
}

function shellOutsideTargets(root: string, command: string): string[] {
  const out: string[] = [];
  const { segments } = splitShell(command);
  const addOutside = (tok: string) => {
    if (!tok || /[$`*?[\]{}<>|&~]/.test(tok)) return;
    const abs = path.resolve(root, tok);
    const rel = path.relative(root, abs);
    if (abs !== root && (rel.startsWith("..") || path.isAbsolute(rel))) out.push(tok);
  };
  for (const segment of segments) {
    const tokens = tokenizeSegment(segment);
    if (!tokens.length) continue;
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.startsWith(">")) {
        const rest = tok.replace(/^>+/, "");
        addOutside(rest || tokens[i + 1] || "");
        continue;
      }
      if (tok === "<" || tok.startsWith("<") || tok.startsWith("-") || tok.includes("=")) continue;
      if (tok.includes("/") || tok.startsWith("..")) addOutside(tok);
    }
  }
  return out;
}

const SNAPSHOT_SHELL_COMMANDS = new Set([
  "printf",
  "echo",
  "cat",
  "touch",
  "tee",
  "rm",
  "rmdir",
  "unlink",
  "shred",
  "dd",
  "find",
  "cp",
  "mv",
  "mkdir",
]);
const FIND_VALUE_FLAGS = new Set([
  "-name",
  "-iname",
  "-path",
  "-ipath",
  "-type",
  "-size",
  "-mtime",
  "-mmin",
  "-maxdepth",
  "-mindepth",
  "-perm",
  "-user",
  "-group",
  "-newer",
  "-regex",
  "-iregex",
]);
const FIND_OUTPUT_FLAGS = new Set(["-fprint", "-fprint0", "-fprintf", "-fls"]);

/** True only when every path component is inside the workspace snapshot root and is not a symlink, skipped folder or secret. */
function pathSnapshotSafe(root: string, raw: string, allowRoot = false): boolean {
  if (!raw || /[$`*?[\]{}<>|&~\r\n]/.test(raw)) return false;
  const abs = path.resolve(root, raw);
  if (abs === root) return allowRoot;
  const rel = path.relative(root, abs);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return false;
  if (isSecretWorkspacePath(root, abs)) return false;
  const parts = rel.split(path.sep).filter(Boolean);
  if (parts.length && SKIP_DIRS.has(parts[0])) return false;
  let cur = root;
  for (const part of parts) {
    cur = path.join(cur, part);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) return false;
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") break;
      return false;
    }
  }
  return true;
}

/** A one-way shell command is undoable only when it consists of snapshot-visible file/folder operations inside the workspace. */
function oneWayShellCoveredBySnapshot(root: string, command: string): boolean {
  const { segments } = splitShell(command);
  let sawCommand = false;
  for (const segment of segments) {
    const tokens = tokenizeSegment(segment);
    if (!tokens.length) continue;
    const cmd = baseName(tokens[0]).toLowerCase();
    if (!SNAPSHOT_SHELL_COMMANDS.has(cmd)) return false;
    sawCommand = true;
    for (let i = 1; i < tokens.length; i++) {
      const tok = tokens[i];
      if (!tok || tok === "--" || tok === "|" || tok === "&&" || tok === ";") continue;
      if (tok.startsWith(">")) {
        const rest = tok.replace(/^>+/, "");
        const target = rest || tokens[i + 1] || "";
        if (!rest) i += 1;
        if (!pathSnapshotSafe(root, target)) return false;
        continue;
      }
      if (tok.startsWith("<")) continue;
      if (tok === "&" || tok === "||") continue;
      if (tok.startsWith("-")) {
        if (cmd === "find") {
          if (FIND_OUTPUT_FLAGS.has(tok)) return false;
          if (FIND_VALUE_FLAGS.has(tok)) {
            const value = tokens[i + 1] || "";
            i += 1;
            if (tok === "-newer" && !pathSnapshotSafe(root, value)) return false;
          }
        }
        continue;
      }
      const eq = tok.indexOf("=");
      if (eq > 0) {
        const key = tok.slice(0, eq);
        const value = tok.slice(eq + 1);
        if (cmd === "dd") {
          if (key === "of" && !pathSnapshotSafe(root, value)) return false;
          continue;
        }
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
      }
      if (!pathSnapshotSafe(root, tok, cmd === "find" || cmd === "cp" || cmd === "mv")) return false;
    }
  }
  return sawCommand;
}

function addNotRestored(list: TurnUndoNotRestored[], item: TurnUndoNotRestored): void {
  if (list.some((x) => x.path === item.path)) return;
  list.push(item);
}

/** Compare the finished turn to its start baseline and save the turn's undo record. */
export function finalizeTurnUndo(store: Store, turn: TurnRuntime, projectPath: string): TurnUndoInfo | undefined {
  const baseline = turn.undoBaseline;
  if (!baseline) return undefined;
  const root = realRootFor(projectPath);
  if (!root || root !== baseline.root) return undefined;
  let current: Map<string, TurnUndoBaselineFile>;
  let currentDirs: Set<string>;
  try {
    const scanned = scanWorkspace(root);
    current = scanned.files;
    currentDirs = scanned.dirs;
  } catch {
    return undefined;
  }
  const files: TurnUndoFileRec[] = [];
  const dirs: TurnUndoDirRec[] = [];
  const notRestorable: TurnUndoNotRestored[] = [];
  const names = new Set<string>([...baseline.files.keys(), ...current.keys()]);
  for (const rel of [...names].sort()) {
    const before = baseline.files.get(rel);
    const after = current.get(rel);
    if (before && after && before.bytes && after.bytes && before.bytes.equals(after.bytes)) continue;
    if (before && after && !before.bytes && !after.bytes && before.size === after.size && before.mtimeMs === after.mtimeMs) continue;
    if (!before && !after) continue;
    if (before && !after) {
      if (!before.bytes) {
        addNotRestored(notRestorable, { path: rel, reason: before.reason || "The app could not snapshot it before the turn" });
        continue;
      }
      files.push({
        path: rel,
        existedBefore: true,
        beforeBase64: before.bytes.toString("base64"),
        size: before.bytes.length,
        afterExisted: false,
        afterHash: null,
        afterSize: 0,
        afterMtimeMs: 0,
        mode: before.mode,
      });
      continue;
    }
    if (!before && after) {
      files.push({
        path: rel,
        existedBefore: false,
        beforeBase64: null,
        size: 0,
        afterExisted: true,
        afterHash: after.bytes ? sha256(after.bytes) : null,
        afterSize: after.size,
        afterMtimeMs: after.mtimeMs,
        mode: after.mode,
      });
      continue;
    }
    if (before && after) {
      if (!before.bytes) {
        addNotRestored(notRestorable, { path: rel, reason: before.reason || "The app could not snapshot it before the turn" });
        continue;
      }
      files.push({
        path: rel,
        existedBefore: true,
        beforeBase64: before.bytes.toString("base64"),
        size: before.bytes.length,
        afterExisted: true,
        afterHash: after.bytes ? sha256(after.bytes) : null,
        afterSize: after.size,
        afterMtimeMs: after.mtimeMs,
        mode: before.mode,
      });
    }
  }
  for (const rel of [...new Set([...baseline.dirs, ...currentDirs])].sort()) {
    const before = baseline.dirs.has(rel);
    const after = currentDirs.has(rel);
    if (before && !after) dirs.push({ path: rel, existedBefore: true });
    else if (!before && after) dirs.push({ path: rel, existedBefore: false });
  }
  // Shell effects outside the workspace or outside the snapshot are not visible in the workspace
  // diff; one-way steps with no snapshot coverage stay not undoable and are named in the receipt.
  for (const edit of turn.edits) {
    if (edit.kind === "shell" && edit.command) {
      const outside = shellOutsideTargets(root, edit.command);
      for (const target of outside) {
        addNotRestored(notRestorable, {
          path: target,
          reason: "Outside the workspace; the app cannot undo changes outside the workspace.",
        });
      }
      if (edit.doorClass === "one-way" && outside.length === 0 && !oneWayShellCoveredBySnapshot(root, edit.command)) {
        addNotRestored(notRestorable, {
          path: edit.command.slice(0, 120),
          reason: "This one-way shell step cannot be snapshotted; its effects are not undoable.",
        });
      }
    } else if (edit.path) {
      const abs = path.resolve(root, edit.path);
      const rel = path.relative(root, abs);
      if (abs !== root && (rel.startsWith("..") || path.isAbsolute(rel))) {
        addNotRestored(notRestorable, {
          path: edit.path,
          reason: "Outside the workspace; the app cannot restore changes outside the workspace.",
        });
      }
    }
  }
  if (files.length === 0 && dirs.length === 0 && notRestorable.length === 0) return undefined;
  const rec: TurnUndoRec = {
    id: turn.id,
    sessionId: turn.sessionId,
    turnId: turn.id,
    at: Date.now(),
    files,
    ...(dirs.length ? { dirs } : {}),
    notRestorable,
  };
  try {
    store.saveTurnUndo(rec);
  } catch {
    return undefined;
  }
  return { files: files.map((f) => f.path), notRestorable };
}

function pathConflict(realRoot: string, rel: string): string | null {
  const abs = path.resolve(realRoot, rel);
  if (abs === realRoot || !abs.startsWith(realRoot + path.sep)) return "Path is outside the workspace.";
  if (isSecretWorkspacePath(realRoot, abs)) return "Secret file cannot be restored.";
  let cur = realRoot;
  for (const seg of path.relative(realRoot, abs).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) return "Path now contains a symlink.";
      if (st.isDirectory() && cur === abs) return "Path is now a folder.";
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") break;
      return String((err as Error)?.message || err);
    }
  }
  return null;
}

function dirPathConflict(realRoot: string, rel: string): string | null {
  const abs = path.resolve(realRoot, rel);
  if (abs === realRoot || !abs.startsWith(realRoot + path.sep)) return "Path is outside the workspace.";
  if (isSecretWorkspacePath(realRoot, abs)) return "Secret folder cannot be restored.";
  let cur = realRoot;
  const parts = path.relative(realRoot, abs).split(path.sep).filter(Boolean);
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink()) return "Path now contains a symlink.";
      if (i < parts.length - 1 && !st.isDirectory()) return "Path contains a file.";
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === "ENOENT") break;
      return String((err as Error)?.message || err);
    }
  }
  return null;
}

function currentState(abs: string): { exists: boolean; regular: boolean; size: number; mtimeMs: number; hash: string | null } {
  try {
    const st = fs.lstatSync(abs);
    if (!st.isFile()) return { exists: true, regular: false, size: st.size, mtimeMs: st.mtimeMs, hash: null };
    const bytes = st.size <= MAX_UNDO_FILE_BYTES ? readRegular(abs, MAX_UNDO_FILE_BYTES) : null;
    return { exists: true, regular: true, size: st.size, mtimeMs: st.mtimeMs, hash: bytes ? sha256(bytes) : null };
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { exists: false, regular: true, size: 0, mtimeMs: 0, hash: null };
    return { exists: true, regular: false, size: 0, mtimeMs: 0, hash: null };
  }
}

function writeRestored(abs: string, bytes: Buffer, mode: number): void {
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  let tmp: string | null = null;
  let fd: number | null = null;
  try {
    for (let i = 0; i < 8 && fd === null; i++) {
      const candidate = path.join(path.dirname(abs), ".stolos-undo-" + process.pid + "-" + uid("tmp") + ".tmp");
      try {
        fd = openNoFollowSync(candidate, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL, mode || 0o666);
        tmp = candidate;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "EEXIST") continue;
        throw err;
      }
    }
    if (fd === null || tmp === null) throw new Error("Could not create a temporary file");
    fs.writeFileSync(fd, bytes);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(tmp, abs);
    tmp = null;
    try {
      fs.chmodSync(abs, mode);
    } catch {
      // mode preservation is best effort
    }
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    if (tmp) {
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }
}

function summarize(result: Omit<TurnUndoResult, "summary">): string {
  if (result.status === "undone") {
    return "Undone: restored " + result.restored.length + (result.restored.length === 1 ? " file." : " files.");
  }
  return (
    "Partially undone: restored " +
    result.restored.length +
    (result.restored.length === 1 ? " file" : " files") +
    ". Not restored: " +
    result.notRestored.length +
    (result.notRestored.length === 1 ? " file." : " files.")
  );
}

export type UndoTurnCtx = {
  store: Store;
  emit: (sessionId: string | undefined, type: string, data: Record<string, unknown>) => FleetEvent;
  eventsFor: (sessionId: string) => FleetEvent[];
  isRuntimeBusy: (sessionId: string) => boolean;
  tick: () => number;
};

/** Undo every file change from one finished turn; name anything that cannot be restored. */
export async function undoTurn(ctx: UndoTurnCtx, sessionId: string, turnId: string): Promise<TurnUndoResult> {
  const session = ctx.store.getSession(sessionId);
  if (!session) throw Object.assign(new Error("Unknown session"), { status: 404 });
  const project = ctx.store.getProject(session.projectId);
  if (!project) throw Object.assign(new Error("Unknown project"), { status: 404 });
  if (ctx.isRuntimeBusy(sessionId)) {
    throw Object.assign(new Error("A turn is running in this run; wait for it to finish before undoing a turn"), { status: 409 });
  }
  const rec = ctx.store.getTurnUndo(sessionId, turnId);
  if (!rec) throw Object.assign(new Error("This turn has nothing to undo"), { status: 404 });
  if (rec.result) return rec.result;
  const realRoot = realRootFor(project.path);
  if (!realRoot) throw Object.assign(new Error("Workspace folder no longer exists: " + project.path), { status: 400 });

  const restored: string[] = [];
  const notRestored: TurnUndoNotRestored[] = [];
  for (const file of rec.files) {
    try {
      const conflict = pathConflict(realRoot, file.path);
      if (conflict) {
        addNotRestored(notRestored, { path: file.path, reason: conflict });
        continue;
      }
      const abs = path.resolve(realRoot, file.path);
      const cur = currentState(abs);
      if (file.afterExisted) {
        if (!cur.exists || !cur.regular) {
          addNotRestored(notRestored, { path: file.path, reason: "Changed outside the app after this turn; left unchanged." });
          continue;
        }
        const same = file.afterHash !== null ? cur.hash === file.afterHash : cur.size === file.afterSize && cur.mtimeMs === file.afterMtimeMs;
        if (!same) {
          addNotRestored(notRestored, { path: file.path, reason: "Changed outside the app after this turn; left unchanged." });
          continue;
        }
      } else if (cur.exists) {
        addNotRestored(notRestored, { path: file.path, reason: "Created again outside the app after this turn; left unchanged." });
        continue;
      }
      if (file.existedBefore) {
        if (typeof file.beforeBase64 !== "string") {
          addNotRestored(notRestored, { path: file.path, reason: "Undo snapshot data is missing; left unchanged." });
          continue;
        }
        const bytes = Buffer.from(file.beforeBase64, "base64");
        if (file.size > 0 && bytes.length !== file.size) {
          addNotRestored(notRestored, { path: file.path, reason: "Undo snapshot data is corrupt; left unchanged." });
          continue;
        }
        writeRestored(abs, bytes, file.mode);
      } else {
        fs.unlinkSync(abs);
      }
      restored.push(file.path);
    } catch (err) {
      addNotRestored(notRestored, { path: file.path, reason: String((err as Error)?.message || err) });
    }
  }
  const dirRecs = [...(rec.dirs || [])];
  const depthOf = (rel: string) => rel.split(path.sep).filter(Boolean).length;
  for (const d of dirRecs.filter((x) => x.existedBefore).sort((a, b) => depthOf(a.path) - depthOf(b.path))) {
    try {
      const abs = path.resolve(realRoot, d.path);
      const conflict = dirPathConflict(realRoot, d.path);
      if (conflict) {
        addNotRestored(notRestored, { path: d.path, reason: conflict });
        continue;
      }
      try {
        if (fs.lstatSync(abs).isDirectory()) continue;
        addNotRestored(notRestored, { path: d.path, reason: "Path is now a file or symlink; left unchanged." });
        continue;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") throw err;
      }
      fs.mkdirSync(abs, { recursive: true });
      restored.push(d.path);
    } catch (err) {
      addNotRestored(notRestored, { path: d.path, reason: String((err as Error)?.message || err) });
    }
  }
  for (const d of dirRecs.filter((x) => !x.existedBefore).sort((a, b) => depthOf(b.path) - depthOf(a.path))) {
    try {
      const abs = path.resolve(realRoot, d.path);
      const conflict = dirPathConflict(realRoot, d.path);
      if (conflict) {
        addNotRestored(notRestored, { path: d.path, reason: conflict });
        continue;
      }
      let st: fs.Stats;
      try {
        st = fs.lstatSync(abs);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") continue;
        throw err;
      }
      if (!st.isDirectory() || st.isSymbolicLink()) {
        addNotRestored(notRestored, { path: d.path, reason: "Path is now a file or symlink; left unchanged." });
        continue;
      }
      if (fs.readdirSync(abs).length > 0) {
        addNotRestored(notRestored, { path: d.path, reason: "Folder is not empty; left unchanged." });
        continue;
      }
      fs.rmdirSync(abs);
      restored.push(d.path);
    } catch (err) {
      addNotRestored(notRestored, { path: d.path, reason: String((err as Error)?.message || err) });
    }
  }
  for (const item of rec.notRestorable) addNotRestored(notRestored, item);

  const status: TurnUndoResult["status"] = notRestored.length === 0 ? "undone" : "partial";
  const result: TurnUndoResult = {
    ok: status === "undone",
    status,
    restored,
    notRestored,
    summary: "",
    at: ctx.tick(),
  };
  result.summary = summarize(result);
  rec.result = result;
  try {
    ctx.store.saveTurnUndo(rec);
  } catch {
    // The files are already restored; the event below still records the result for this session.
  }
  const events = ctx.eventsFor(sessionId);
  let gateEvent: FleetEvent | null = null;
  for (const ev of events) {
    if (ev.type === "gate" && ev.data?.turnId === turnId && ev.data?.result) gateEvent = ev;
  }
  if (gateEvent) {
    const gate = structuredClone(gateEvent.data.result as GateResult);
    gate.undo = { ...(gate.undo || { files: rec.files.map((f) => f.path), notRestorable: rec.notRestorable }), result };
    gate.receiptText = appendUndoReceipt(gate.receiptText || "", result);
    ctx.emit(sessionId, "gate", { result: gate, turnId });
  }
  ctx.emit(sessionId, "turn.undone", { turnId, result });
  return result;
}
