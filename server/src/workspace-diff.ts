import fs from "node:fs";
import path from "node:path";
import { isSecretWorkspacePath, openReadFileNoFollow, readBytesFromFd, sha256 } from "./util.ts";
import { baseName, extractEmbeddedCommands, splitShell, tokenizeSegment } from "./shell-parse.ts";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_BYTES = 64 * 1024 * 1024;
const MAX_FILES = 2000;
const SKIP_DIRS = new Set([".git", "node_modules"]);

export type WorkspaceFileState = {
  size: number;
  mtimeMs: number;
  hash: string | null;
  reason?: string;
};

export type WorkspaceSnapshot = {
  root: string;
  files: Map<string, WorkspaceFileState>;
  dirs: Set<string>;
  truncated: boolean;
};

export type WorkspaceStepChange = {
  /** Changed workspace-relative paths (or command paths when the fallback parser was used). */
  paths: string[];
  /** snapshot = before/after workspace diff; command = no usable snapshot, parsed the command. */
  source: "snapshot" | "command" | "none";
};

function readHash(abs: string, maxBytes: number): string | null {
  try {
    const opened = openReadFileNoFollow(abs);
    try {
      if (opened.stat.size > maxBytes) return null;
      const bytes = readBytesFromFd(opened.fd, opened.stat.size);
      return sha256(bytes);
    } finally {
      fs.closeSync(opened.fd);
    }
  } catch {
    return null;
  }
}

/** Capture workspace file hashes before or after a shell step (same visibility rules as undo). */
export function captureWorkspaceSnapshot(projectPath: string): WorkspaceSnapshot | null {
  let root: string;
  try {
    if (!projectPath || !fs.statSync(projectPath).isDirectory()) return null;
    root = fs.realpathSync(projectPath);
  } catch {
    return null;
  }
  const files = new Map<string, WorkspaceFileState>();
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
      if (files.size >= MAX_FILES) {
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
      if (stat.size > MAX_FILE_BYTES) {
        files.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, hash: null, reason: "Larger than the 2 MB snapshot limit" });
      } else if (storedBytes + stat.size > MAX_TOTAL_BYTES) {
        files.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, hash: null, reason: "Workspace is too large to snapshot" });
      } else {
        const hash = readHash(abs, MAX_FILE_BYTES);
        if (hash === null) {
          files.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, hash: null, reason: "The app could not read it" });
        } else {
          storedBytes += stat.size;
          files.set(rel, { size: stat.size, mtimeMs: stat.mtimeMs, hash });
        }
      }
    }
  };
  walk(root);
  return { root, files, dirs, truncated };
}

function sameFile(a: WorkspaceFileState, b: WorkspaceFileState): boolean {
  if (a.hash !== null && b.hash !== null) return a.hash === b.hash;
  return a.size === b.size && a.mtimeMs === b.mtimeMs;
}

/** Return every file created, changed or deleted between two workspace snapshots. */
export function diffWorkspaceSnapshots(before: WorkspaceSnapshot, after: WorkspaceSnapshot): string[] {
  const changed: string[] = [];
  const names = new Set<string>([...before.files.keys(), ...after.files.keys()]);
  for (const rel of names) {
    const a = before.files.get(rel);
    const b = after.files.get(rel);
    if (a && b) {
      if (!sameFile(a, b)) changed.push(rel);
      continue;
    }
    if (a || b) changed.push(rel);
  }
  return changed.sort();
}

const INLINE_WRITERS = new Set(["python", "python3", "node", "nodejs", "perl", "ruby", "php", "deno", "bun"]);
const SHELL_BASES = new Set(["bash", "sh", "zsh", "dash", "fish", "ksh"]);
const FILE_WRITERS = new Set(["rm", "rmdir", "unlink", "shred", "mv", "cp", "ln", "touch", "truncate", "tee", "chmod", "chown", "install"]);
const FIND_WRITE_FLAGS = new Set(["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls"]);
const PREFIX_WRAPPERS = new Set(["env", "sudo", "nohup", "command", "exec", "time", "nice"]);

function cleanTarget(raw: string): string {
  let t = raw.trim();
  if ((t.startsWith("'") && t.endsWith("'")) || (t.startsWith('"') && t.endsWith('"'))) t = t.slice(1, -1);
  if (t.startsWith("./")) t = t.slice(2);
  return t;
}

function targetIsFile(raw: string): boolean {
  const t = cleanTarget(raw);
  if (!t || t === "-") return false;
  if (/^\/dev\/(?:null|stdout|stderr|tty)$/.test(t)) return false;
  return !/[$`*?[\]{}]/.test(t) || t.includes("/");
}

function redirectTargets(command: string): string[] {
  const out: string[] = [];
  const c = command;
  let i = 0;
  let quote: "" | "'" | '"' = "";
  while (i < c.length) {
    const ch = c[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < c.length) {
        i += 2;
        continue;
      }
      if (ch === quote) quote = "";
      i++;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      i++;
      continue;
    }
    if (ch === "\\" && i + 1 < c.length) {
      i += 2;
      continue;
    }
    if (ch === ">") {
      let j = i + 1;
      if (c[j] === ">" || c[j] === "|") j++;
      if (c[j] === "&") {
        // Descriptor duplication (2>&1, >&2) or close (>&-): no file is written.
        i = j + 1;
        continue;
      }
      while (j < c.length && (c[j] === " " || c[j] === "\t")) j++;
      let target = "";
      let tq: "" | "'" | '"' = "";
      while (j < c.length) {
        const tc = c[j];
        if (tq) {
          if (tc === "\\" && tq === '"' && j + 1 < c.length) {
            target += c[j + 1];
            j += 2;
            continue;
          }
          if (tc === tq) {
            tq = "";
            j++;
            continue;
          }
          target += tc;
          j++;
          continue;
        }
        if (tc === "'" || tc === '"') {
          tq = tc;
          j++;
          continue;
        }
        if (/[\s;|&<>()]/.test(tc)) break;
        target += tc;
        j++;
      }
      if (target && targetIsFile(target)) out.push(cleanTarget(target));
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

function stripCommandPrefixes(tokens: string[]): string[] {
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(t)) {
      i++;
      continue;
    }
    const base = baseName(t);
    if (!PREFIX_WRAPPERS.has(base)) break;
    i++;
    if (base === "timeout") {
      while (i < tokens.length && tokens[i].startsWith("-")) {
        const flag = tokens[i++];
        if (["-s", "--signal", "-k", "--kill-after"].includes(flag)) i++;
      }
      if (i < tokens.length) i++;
      continue;
    }
    if (base === "nice") {
      while (i < tokens.length && tokens[i].startsWith("-")) {
        const flag = tokens[i++];
        if (flag === "-n") i++;
      }
      continue;
    }
    if (base === "sudo" || base === "env") {
      while (i < tokens.length && tokens[i].startsWith("-")) {
        const flag = tokens[i++];
        if (base === "sudo" && ["-u", "-g", "-p", "-C", "-h", "-r", "-t", "-T", "-U"].includes(flag)) i++;
        if (base === "env" && ["-u", "--unset", "-C", "--chdir", "-S", "--split-string"].includes(flag)) i++;
      }
      continue;
    }
  }
  return tokens.slice(i);
}

/** Command-only fallback when no before/after workspace snapshot exists. */
export function detectShellCommandWrites(command: string): { writes: boolean; paths: string[] } {
  const text = String(command || "");
  const paths: string[] = [];
  let writes = false;
  const add = (p: string) => {
    const t = cleanTarget(p);
    if (!t || t === "-" || /^\/dev\/(?:null|stdout|stderr|tty)$/.test(t)) return;
    if (!paths.includes(t)) paths.push(t);
  };
  const hasHeredoc = /<<-?\s*['"]?[A-Za-z_\\]/.test(text);
  if (hasHeredoc) writes = true;
  for (const target of redirectTargets(text)) {
    writes = true;
    add(target);
  }
  const visit = (cmd: string, depth: number): void => {
    if (depth > 4 || !cmd.trim()) return;
    if (/<<-?\s*['"]?[A-Za-z_\\]/.test(cmd)) writes = true;
    for (const target of redirectTargets(cmd)) {
      writes = true;
      add(target);
    }
    for (const embedded of extractEmbeddedCommands(cmd)) visit(embedded, depth + 1);
    for (const segment of splitShell(cmd).segments) {
      let tokens = tokenizeSegment(segment);
      if (!tokens.length) continue;
      tokens = stripCommandPrefixes(tokens);
      if (!tokens.length) continue;
      const base = baseName(tokens[0]);
      const args = tokens.slice(1);
      if (base === "sed") {
        if (args.some((a) => /^-[A-Za-z]*i/.test(a) || a.startsWith("--in-place"))) {
          writes = true;
          const plain = args.filter((a) => !a.startsWith("-"));
          if (plain.length) add(plain[plain.length - 1]);
        }
        continue;
      }
      if (base === "find") {
        if (args.some((a) => FIND_WRITE_FLAGS.has(a))) writes = true;
        continue;
      }
      if (base === "awk" || base === "gawk" || base === "mawk" || base === "nawk") {
        if (args.some((a) => a === "--inplace" || a.startsWith("--inplace=") || a === "-i") || /\bsystem\s*\(/.test(args.join(" "))) writes = true;
        continue;
      }
      if (INLINE_WRITERS.has(base)) {
        const inline = args.some(
          (a) =>
            a === "-" ||
            a === "-c" ||
            a === "-e" ||
            a === "--eval" ||
            a === "--print" ||
            a.startsWith("--eval=") ||
            a.startsWith("--print=") ||
            /^-[A-Za-z]*[ce]$/.test(a),
        );
        if (inline || hasHeredoc) writes = true;
        continue;
      }
      if (SHELL_BASES.has(base)) {
        const cIdx = args.findIndex((a) => a === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
        if (cIdx >= 0 && args[cIdx + 1] !== undefined) visit(args[cIdx + 1], depth + 1);
        else if (hasHeredoc) writes = true;
        continue;
      }
      if (base === "eval" && args.length) {
        visit(args.join(" "), depth + 1);
        continue;
      }
      if (base === "dd") {
        for (const a of args) {
          if (a.startsWith("of=")) {
            writes = true;
            add(a.slice(3));
          }
        }
        continue;
      }
      if (FILE_WRITERS.has(base)) {
        writes = true;
        if (base === "tee") {
          for (const a of args) if (!a.startsWith("-") && a !== "-p" && a !== "-i") add(a);
        } else if (base === "cp" || base === "mv" || base === "ln" || base === "install") {
          const plain: string[] = [];
          for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a.startsWith("-")) {
              if (["-t", "--target-directory", "-S", "--suffix"].includes(a)) i++;
              continue;
            }
            plain.push(a);
          }
          for (const p of plain) add(p);
        } else {
          for (let i = 0; i < args.length; i++) {
            const a = args[i];
            if (a.startsWith("-")) {
              if (a === "-t" || a === "--target-directory") i++;
              continue;
            }
            add(a);
          }
        }
        continue;
      }
      if ((base === "curl" || base === "wget") && args.some((a) => /^(?:-o|-O|--output|--output-document|-T|--upload-file)/.test(a))) {
        writes = true;
        const idx = args.findIndex((a) => /^(?:-o|--output|--output-document|-T|--upload-file)$/.test(a));
        if (idx >= 0 && args[idx + 1]) add(args[idx + 1]);
        else {
          const inline = args.find((a) => /^--(?:output|output-document|upload-file)=/.test(a));
          if (inline) add(inline.slice(inline.indexOf("=") + 1));
        }
      }
    }
  };
  visit(text, 0);
  return { writes, paths };
}

/** Diff a shell step's before/after snapshots; fall back to the command parser only without a snapshot. */
export function shellStepChanges(input: {
  before: WorkspaceSnapshot | null;
  after: WorkspaceSnapshot | null;
  command: string;
}): WorkspaceStepChange {
  const { before, after, command } = input;
  if (before && after && !before.truncated && !after.truncated) {
    return { paths: diffWorkspaceSnapshots(before, after), source: "snapshot" };
  }
  const parsed = detectShellCommandWrites(command);
  if (!parsed.writes) return { paths: [], source: "none" };
  return { paths: parsed.paths, source: "command" };
}

const TAIL_GATE_FILE_WRITERS = new Set([
  "rm", "rmdir", "unlink", "shred", "mv", "cp", "ln", "touch", "truncate", "tee", "chmod", "chown", "install", "mkdir", "dd", "patch",
]);

function tokenBase(word: string): string {
  return word.includes("/") ? word.slice(word.lastIndexOf("/") + 1) : word;
}

const GATE_WRITE_SCRIPTS = new Set([
  "build", "prebuild", "postbuild", "dev", "start", "prepare", "prepublish", "prepublishOnly", "install", "postinstall",
  "codegen", "generate", "migrate", "fix", "format", "lint:fix", "update", "release", "deploy",
]);
const GATE_GIT_WRITERS = new Set([
  "checkout", "switch", "restore", "reset", "clean", "rm", "mv", "apply", "am", "cherry-pick", "rebase", "merge",
  "stash", "pull", "clone", "init", "commit", "add", "tag", "branch", "config", "gc", "prune", "worktree",
]);
const GATE_PACKAGE_DIRTY = new Set(["install", "i", "ci", "add", "remove", "uninstall", "update", "upgrade", "dedupe", "prune", "publish", "pack", "init", "version"]);
const GATE_STOP_BASES = new Set([
  ...TAIL_GATE_FILE_WRITERS, ...INLINE_WRITERS, ...SHELL_BASES, "sed", "awk", "gawk", "mawk", "nawk", "find", "npm", "yarn", "pnpm", "bun", "make", "git", "eval", "curl", "wget",
]);

function gateTokenBase(word: string): string {
  const clean = word.replace(/^['"]+|['"]+$/g, "");
  const base = tokenBase(clean);
  return base === "npx" || base === "bunx" ? base : base.replace(/^.*\//, "");
}

/**
 * True when a "check" command string itself shows a file-changing shape. The gate uses this
 * only for check-only receipts with zero recorded edits, so a write hidden in a check command
 * cannot read as CHECK_PASSED. Kept identical to check_command_may_write in core/rattle/src/main.rt.
 */
export function checkCommandMayWrite(command: string): boolean {
  // Receipts percent-encode control characters (newlines and tabs) in check commands.
  const c = String(command || "").replace(/%0[aAdD9]/g, (m) => (m.toUpperCase() === "%09" ? "\t" : "\n"));
  if (!c) return false;
  if (/<<-?\s*['"]?[A-Za-z_\\]/.test(c)) return true;
  if (redirectTargets(c).length > 0) return true;
  const words = c.split(/[\s;|&()<>]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const base = gateTokenBase(words[i]);
    if (TAIL_GATE_FILE_WRITERS.has(base)) return true;
    if (base === "sed") {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[j];
        const nextBase = gateTokenBase(a);
        if (GATE_STOP_BASES.has(nextBase) && nextBase !== "sed") break;
        if (/^-[A-Za-z]*i/.test(a) || a.startsWith("--in-place")) return true;
      }
    }
    if (base === "find") {
      for (let j = i + 1; j < words.length; j++) {
        if (FIND_WRITE_FLAGS.has(words[j])) return true;
        if (GATE_STOP_BASES.has(gateTokenBase(words[j]))) break;
      }
    }
    if (INLINE_WRITERS.has(base)) {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[j];
        if (GATE_STOP_BASES.has(gateTokenBase(a)) && !a.startsWith("-")) break;
        if (a === "-" || a === "-c" || a === "-e" || a === "--eval" || a === "--print" || a.startsWith("--eval=") || a.startsWith("--print=") || /^-[A-Za-z]*[ce]$/.test(a)) return true;
      }
    }
    if (SHELL_BASES.has(base)) {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[j];
        if (a === "-c" || /^-[A-Za-z]*c$/.test(a)) return true;
        if (GATE_STOP_BASES.has(gateTokenBase(a)) && !a.startsWith("-")) break;
      }
    }
    if (base === "make" || base === "gmake") return true;
    if (base === "git") {
      for (let j = i + 1; j < words.length; j++) {
        const a = words[j];
        if (a.startsWith("-")) continue;
        if (GATE_GIT_WRITERS.has(a)) return true;
        break;
      }
    }
    if (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") {
      let j = i + 1;
      while (j < words.length && words[j].startsWith("-")) {
        if (["-C", "--prefix", "--cwd", "-c", "--dir"].includes(words[j])) j++;
        j++;
      }
      const sub = words[j] || "";
      if (GATE_PACKAGE_DIRTY.has(sub)) return true;
      if (sub === "run" || sub === "run-script") {
        const script = words[j + 1] || "";
        if (GATE_WRITE_SCRIPTS.has(script)) return true;
      } else if ((base === "yarn" || base === "pnpm") && GATE_WRITE_SCRIPTS.has(sub)) return true;
    }
  }
  return false;
}
