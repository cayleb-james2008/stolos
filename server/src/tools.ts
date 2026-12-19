import path from "node:path";
import { toolCommand } from "./diff.ts";
import type { PermissionOption, PromptImage, ToolState } from "./types.ts";
import { resolveWithin } from "./util.ts";

export type PermissionDecision = { allowed: boolean; always: boolean };

export type PermissionWaiter = {
  rpcId: number;
  sessionId: string;
  requestId: string;
  toolCallId: string | null;
  requestedAt: number;
  options: PermissionOption[];
  mutationPath?: string;
  fsWrite?: { path: string; rel: string; content: string };
  fsToolId?: string;
};

/** Canonical workspace-relative path for receipt edits and dedupe. */
export function normalizedToolPath(rawPath: string, projectPath: string | undefined): string {
  if (!projectPath || !rawPath) return rawPath;
  const abs = resolveWithin(projectPath, rawPath);
  if (!abs) return rawPath;
  return path.relative(projectPath, abs) || rawPath;
}

export function sanitizeCaps(caps: any): Record<string, unknown> {
  if (!caps || typeof caps !== "object") return {};
  return {
    loadSession: Boolean(caps.loadSession),
    sessionCapabilities: caps.sessionCapabilities ? Object.keys(caps.sessionCapabilities) : [],
    promptCapabilities: caps.promptCapabilities || null,
  };
}

/** Decide a permission option strictly from the options the engine offered. */
export function permissionDecision(options: PermissionOption[], optionId: string | null): PermissionDecision {
  if (!optionId) return { allowed: false, always: false };
  const chosen = options.find((o) => o.optionId === optionId);
  if (!chosen) return { allowed: false, always: false };
  const kind = String(chosen.kind || "");
  if (kind) return { allowed: kind.startsWith("allow"), always: kind === "allow_always" };
  const optionLabel = String(chosen.optionId || "");
  const label = optionLabel + " " + String(chosen.name || "");
  const allowed = /^allow/i.test(optionLabel) || /^\s*allow/i.test(label);
  return { allowed, always: allowed && /always/i.test(label) };
}

export function isMutationTool(tool: ToolState): boolean {
  const kind = String(tool.kind || "");
  if (["edit", "delete", "move"].includes(kind)) return true;
  return /(^|_)(write|edit|delete|move|patch|apply)/i.test(String(tool.name || "")) && kind !== "execute";
}

export function isExecuteTool(tool: ToolState): boolean {
  if (tool.kind === "execute") return true;
  return /^(shell|bash|exec|execute|run_command|terminal)$/i.test(String(tool.name || ""));
}

// A check is a shell command that verifies the workspace (tests, build, lint, typecheck, a script, an
// assertion) rather than reading or changing it. Receipts only record checks, so "VERIFIED" means a real
// verification passed after the last edit — not that `cat`, `ls`, `git status` or `node --version` exited 0.
const INSPECTION_WORDS = new Set([
  "cat", "head", "tail", "less", "more", "ls", "ll", "la", "dir", "tree", "find", "fd", "pwd",
  "echo", "printf", "true", "false", ":", "sleep", "date", "uname", "whoami", "id", "which",
  "whereis", "type", "command", "env", "printenv", "export", "set", "unset", "shopt", "cd", "pushd",
  "popd", "wc", "stat", "file", "du", "df", "lsblk", "ps", "top", "free", "uptime", "nl", "cut",
  "sort", "uniq", "tr", "column", "clear", "history", "alias", "grep", "egrep", "fgrep", "rg",
  "ag", "ack", "awk", "gawk", "mawk", "sed", "diff", "cmp", "comm", "join", "paste", "fold",
  "fmt", "rev", "tac", "strings", "xxd", "hexdump", "od", "base64", "md5sum", "sha1sum",
  "sha256sum", "realpath", "readlink", "dirname", "basename", "hostname", "locale", "tty",
  "stty", "ulimit", "umask", "wait", "jobs", "bg", "fg", "exit", "return", "break", "continue",
  "eval", "source", ".", "trap", "read", "let", "declare", "local", "typeset", "readonly",
  "getopts", "shift", "readarray", "mapfile",
]);

const MUTATION_WORDS = new Set([
  "rm", "rmdir", "mv", "cp", "ln", "touch", "mkdir", "chmod", "chown", "chgrp", "dd", "truncate",
  "tee", "install", "patch", "mkfifo", "mknod", "shred", "unlink", "rsync", "scp", "ssh", "zip",
  "unzip", "gzip", "gunzip", "sponge",
]);

const PACKAGE_MUTATIONS = new Set([
  "install", "i", "ci", "add", "remove", "rm", "uninstall", "update", "up", "upgrade", "publish",
  "link", "unlink", "init", "version",
]);

const PACKAGE_CHECKS = new Set(["test", "t", "run", "run-script"]);
const PACKAGE_INSPECTION = new Set([
  "ls", "list", "why", "outdated", "view", "info", "show", "search", "help", "whoami", "login",
  "logout", "owner", "ping", "root", "bin", "prefix", "doctor", "fund", "explain", "config",
  "cache", "team", "token", "profile", "repo", "star", "stars", "bugs", "docs", "home",
]);

const PACKAGE_FLAG_VALUES = new Set([
  "--prefix", "-C", "--cwd", "--dir", "--filter", "-F", "--workspace", "-w", "--registry",
  "--cache", "--loglevel", "--userconfig", "--config", "--store-dir", "--virtual-store-dir", "-o",
  "--package", "-p",
]);

const SHELLS = new Set(["sh", "bash", "zsh", "dash", "fish"]);
const INFO_FLAGS = new Set(["--version", "-V", "-version", "--help", "-help", "--usage"]);
const TEST_RUNNER_EMPTY = new Set(["pytest", "py.test", "vitest", "jest", "mocha", "ava", "tap", "rspec", "rake", "tox", "nox", "playwright"]);
const VERIFIERS = new Set([
  "rustc", "vitest", "jest", "mocha", "ava", "tap", "playwright", "cypress", "rspec", "rake",
  "phpunit", "dotnet", "mvn", "mvnw", "gradle", "gradlew", "swift", "xcodebuild", "cmake", "ninja",
  "bazel", "bazelisk", "shellcheck", "hadolint", "mypy", "flake8", "clang", "gcc", "g++",
  "clang++", "javac", "zig", "elm", "sbt", "tox", "nox", "pytest", "py.test",
  "golangci-lint", "staticcheck", "clang-format", "rustfmt", "phpcs",
  "psalm", "phpstan", "biome", "eslint", "stylelint",
]);

const GIT_MUTATIONS = new Set([
  "checkout", "switch", "restore", "reset", "clean", "apply", "am", "merge", "rebase",
  "cherry-pick", "revert", "rm", "mv", "pull", "submodule", "commit", "add", "init", "clone",
  "push", "fetch", "update-index",
]);

type Heredoc = { delim: string; stripTabs: boolean; segmentIndex: number };
type SegmentVerdict = "verify" | "other" | "mutation";

function baseName(word: string): string {
  return word.includes("/") ? word.slice(word.lastIndexOf("/") + 1) : word;
}

function readHeredocBodies(command: string, start: number, docs: Heredoc[]): { pos: number; bodies: string[] } {
  let pos = start;
  const bodies: string[] = [];
  for (const doc of docs) {
    const lines: string[] = [];
    while (pos < command.length) {
      const nl = command.indexOf("\n", pos);
      const lineEnd = nl < 0 ? command.length : nl;
      let line = command.slice(pos, lineEnd).replace(/\r$/, "");
      pos = nl < 0 ? command.length : nl + 1;
      const compare = doc.stripTabs ? line.replace(/^\t+/, "") : line;
      if (compare === doc.delim) break;
      lines.push(line);
    }
    bodies.push(lines.join("\n"));
  }
  return { pos, bodies };
}

function splitShell(command: string): {
  segments: string[];
  mutatingRedirect: boolean;
  heredocBodies: Array<{ segmentIndex: number; body: string }>;
} {
  const segments: string[] = [];
  const heredocBodies: Array<{ segmentIndex: number; body: string }> = [];
  let cur = "";
  let quote: string | null = null;
  let mutatingRedirect = false;
  let heredocs: Heredoc[] = [];
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < command.length) {
        cur += command[++i];
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < command.length) {
      cur += ch + command[++i];
      continue;
    }
    if (ch === "<" && command[i + 1] === "<" && command[i + 2] !== "<") {
      let j = i + 2;
      const stripTabs = command[j] === "-";
      if (stripTabs) j++;
      while (j < command.length && (command[j] === " " || command[j] === "\t")) j++;
      let delim = "";
      while (j < command.length && !/[\s;|&<>()]/.test(command[j])) {
        const d = command[j];
        if (d === "'" || d === '"') {
          j++;
          while (j < command.length && command[j] !== d) delim += command[j++];
          if (command[j] === d) j++;
        } else if (d === "\\") {
          j++;
          if (j < command.length) delim += command[j++];
        } else {
          delim += d;
          j++;
        }
      }
      if (delim) heredocs.push({ delim, stripTabs, segmentIndex: segments.length });
      cur += command.slice(i, j);
      i = j - 1;
      continue;
    }
    if (ch === "\n" && heredocs.length) {
      segments.push(cur);
      cur = "";
      const read = readHeredocBodies(command, i + 1, heredocs);
      for (let k = 0; k < read.bodies.length; k++) {
        heredocBodies.push({ segmentIndex: heredocs[k].segmentIndex, body: read.bodies[k] });
      }
      i = read.pos - 1;
      heredocs = [];
      continue;
    }
    if (ch === ";" || ch === "\n" || ch === "(" || ch === ")") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if ((ch === "&" && command[i + 1] === "&") || (ch === "|" && command[i + 1] === "|")) {
      segments.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (ch === "|") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === "&" && command[i - 1] !== ">" && command[i + 1] !== ">") {
      segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === ">") {
      let j = i + 1;
      if (command[j] === ">") j++;
      if (command[j] === "|") j++;
      if (command[j] === "&" && (command[j + 1] === "-" || /\d/.test(command[j + 1] || ""))) {
        // fd duplication such as 2>&1 or >&2: no file is written
      } else {
        if (command[j] === "&") j++;
        while (j < command.length && /\s/.test(command[j])) j++;
        let target = "";
        while (j < command.length && !/[\s;|&]/.test(command[j])) target += command[j++];
        if (target && !/^\/dev\/(null|stdout|stderr)$/.test(target)) mutatingRedirect = true;
      }
      cur += ch;
      continue;
    }
    cur += ch;
  }
  segments.push(cur);
  return { segments, mutatingRedirect, heredocBodies };
}

function tokenizeSegment(segment: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quote: string | null = null;
  let has = false;
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i];
    if (quote) {
      if (ch === "\\" && quote === '"' && i + 1 < segment.length) {
        cur += segment[++i];
        continue;
      }
      if (ch === quote) {
        quote = null;
        continue;
      }
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      has = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = "";
      has = false;
      continue;
    }
    cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

function stripPrefixes(tokens: string[]): string[] {
  let t = tokens.slice();
  for (let guard = 0; guard < 12; guard++) {
    while (t.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) t.shift();
    const first = t[0] || "";
    if (!first) return [];
    if (first === "then" || first === "do" || first === "else" || first === "{") {
      t.shift();
      continue;
    }
    const firstBase = baseName(first);
    if (first === "!") {
      t.shift();
      continue;
    }
    if (firstBase === "time") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-[of]$/.test(flag) || flag === "--output" || flag === "--format")) t.shift();
      }
      continue;
    }
    if (firstBase === "nohup" || firstBase === "stdbuf") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && firstBase === "stdbuf" && /^-[oei]$/.test(flag)) t.shift();
      }
      continue;
    }
    if (firstBase === "env") {
      t.shift();
      while (t.length) {
        if (typeof t[0] === "string" && t[0].startsWith("--split-string=")) {
          const split = (t.shift() || "").slice("--split-string=".length);
          if (split) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (/^-[A-Za-z]*S[A-Za-z]*$/.test(t[0] || "")) {
          t.shift();
          const split = t.shift();
          if (split !== undefined) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (t[0] === "-S" || t[0] === "--split-string") {
          t.shift();
          const split = t.shift();
          if (split !== undefined) t.unshift(...tokenizeSegment(split));
          continue;
        }
        if (t[0] === "-u" || t[0] === "--unset") {
          t.shift();
          t.shift();
          continue;
        }
        if (t[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0])) {
          t.shift();
          continue;
        }
        break;
      }
      continue;
    }
    if (firstBase === "timeout") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-[sk]$/.test(flag) || flag === "--signal" || flag === "--kill-after")) t.shift();
      }
      t.shift();
      continue;
    }
    if (firstBase === "nice") {
      t.shift();
      while (t.length && (t[0].startsWith("-") || /^\+/.test(t[0]))) {
        const flag = t.shift();
        if (flag === "-n") t.shift();
      }
      continue;
    }
    if (firstBase === "sudo" || firstBase === "doas") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-(?:u|g|h|p|C|D|r|t)$/.test(flag) || ["--user", "--group", "--host", "--prompt", "--close-from", "--chroot"].includes(flag))) t.shift();
      }
      continue;
    }
    if (firstBase === "command") {
      if (t[1] === "-v" || t[1] === "-V") return [];
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    if (firstBase === "exec") {
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    if (firstBase === "xargs") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && (/^-(?:n|P|I|L|d|s|E|a)$/.test(flag) || ["--arg-file", "--eof", "--max-args", "--max-procs", "--max-lines", "--delimiter"].includes(flag))) t.shift();
      }
      continue;
    }
    break;
  }
  return t;
}

function firstPositional(args: string[], flagValues: Set<string>): string {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (!a.startsWith("-")) return a;
    if (flagValues.has(a)) i += 2;
    else i += 1;
  }
  return "";
}

function positionalIndex(tokens: string[], flagValues: Set<string>): number {
  let i = 1;
  while (i < tokens.length) {
    const a = tokens[i];
    if (!a.startsWith("-")) return i;
    if (flagValues.has(a)) i += 2;
    else i += 1;
  }
  return -1;
}

function targetAfter(tokens: string[], start: number): string[] {
  let i = start;
  while (i < tokens.length) {
    const a = tokens[i];
    if (a === "--") {
      i++;
      continue;
    }
    if (a === "-p" || a === "--package" || a === "--cache") {
      i += 2;
      continue;
    }
    if (a.startsWith("-")) {
      i++;
      continue;
    }
    return tokens.slice(i);
  }
  return [];
}

function packageSubcommand(tokens: string[]): string {
  const idx = positionalIndex(tokens, PACKAGE_FLAG_VALUES);
  return idx >= 0 ? tokens[idx] : "";
}

function gitVerdict(args: string[]): SegmentVerdict {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === "-C" || a === "-c" || a === "--git-dir" || a === "--work-tree" || a === "--namespace") {
      i += 2;
      continue;
    }
    if (a.startsWith("-")) {
      i++;
      continue;
    }
    break;
  }
  const sub = args[i];
  if (!sub) return "other";
  const rest = args.slice(i + 1);
  if (sub === "diff") return rest.some((a) => a === "--check" || a === "--exit-code") ? "verify" : "other";
  if (sub === "stash") {
    const action = rest.find((a) => !a.startsWith("-")) || "";
    return ["list", "show"].includes(action) ? "other" : "mutation";
  }
  if (sub === "worktree") {
    const act = rest.find((a) => !a.startsWith("-")) || "";
    return ["add", "remove", "move", "prune", "repair", "lock", "unlock"].includes(act) ? "mutation" : "other";
  }
  if (sub === "tag") {
    return rest.some((a) => !a.startsWith("-")) || rest.some((a) => ["-d", "-a", "-f", "-m", "-e"].includes(a) || a.startsWith("--delete")) ? "mutation" : "other";
  }
  if (sub === "branch") {
    return rest.some((a) => !a.startsWith("-")) || rest.some((a) => ["-d", "-D", "-m", "-M", "-c", "-C", "--delete", "--move", "--copy"].includes(a)) ? "mutation" : "other";
  }
  if (sub === "config") {
    if (rest.some((a) => ["--global", "--local", "--file", "--add", "--unset", "--unset-all", "--remove-section", "--rename-section"].includes(a))) return "mutation";
    return rest.filter((a) => !a.startsWith("-")).length >= 2 ? "mutation" : "other";
  }
  if (sub === "remote") {
    const act = rest.find((a) => !a.startsWith("-")) || "";
    return ["add", "remove", "rm", "rename", "set-url", "prune", "update", "set-head"].includes(act) ? "mutation" : "other";
  }
  if (GIT_MUTATIONS.has(sub)) return "mutation";
  return "other";
}

function asksForInfo(args: string[]): boolean {
  return args.some((a) => INFO_FLAGS.has(a));
}

function hasSnapshotUpdateFlag(args: string[]): boolean {
  return args.some(
    (a) =>
      a === "-u" ||
      a === "--update" ||
      a === "--updateSnapshot" ||
      a.startsWith("--updateSnapshot=") ||
      a === "--update-snapshots" ||
      a.startsWith("--update-snapshots=") ||
      a === "--updateSnapshotAll",
  );
}

function knownVerifier(base: string, args: string[], depth: number): SegmentVerdict | null {
  if (asksForInfo(args)) return "other";
  const nonFlag = args.filter((a) => !a.startsWith("-"));
  switch (base) {
    case "tsc": {
      if (args.includes("--init")) return "mutation";
      if (args.includes("--showConfig")) return "other";
      if (args.some((a) => a === "--version" || a === "-v" || a === "-V" || a === "--help" || a === "-h" || a === "--all")) return "other";
      return "verify";
    }
    case "poetry":
    case "pipenv": {
      const sub = firstPositional(args, new Set(["-C", "--directory", "--project"]));
      if (!sub) return "other";
      if (sub === "run") {
        const rest = args.slice(args.indexOf("run") + 1);
        return hasSnapshotUpdateFlag(rest) ? "mutation" : "verify";
      }
      if (sub === "check" || sub === "build") return "verify";
      if (["install", "add", "remove", "update", "lock", "sync", "export", "uninstall", "publish", "clean"].includes(sub)) return "mutation";
      return "other";
    }
    case "uv": {
      const sub = firstPositional(args, new Set(["--directory", "--project", "--python", "-p", "--config-file", "--cache-dir"]));
      if (!sub) return "other";
      if (sub === "run") {
        const rest = args.slice(args.indexOf("run") + 1);
        return hasSnapshotUpdateFlag(rest) ? "mutation" : "verify";
      }
      if (sub === "build") return "verify";
      if (sub === "pip") {
        const rest = args.slice(args.indexOf("pip") + 1);
        const act = firstPositional(rest, new Set(["-p", "--python", "--target", "-t", "--prefix", "--cache-dir"]));
        return ["install", "sync", "compile", "uninstall"].includes(act) ? "mutation" : "other";
      }
      if (["sync", "add", "remove", "lock", "init", "venv"].includes(sub)) return "mutation";
      if (["tool", "python", "cache"].includes(sub)) {
        const rest = args.slice(args.indexOf(sub) + 1);
        const act = firstPositional(rest, new Set());
        return ["install", "uninstall", "update", "prune", "clean", "erase", "remove"].includes(act) ? "mutation" : "other";
      }
      return "other";
    }
    case "node":
    case "nodejs": {
      if (args.length === 0 || args.includes("-v") || args.includes("-p") || args.includes("--print")) return "other";
      return "verify";
    }
    case "python":
    case "python3":
    case "pypy":
    case "pypy3":
      if (args.length === 0 || args.includes("-v")) return "other";
      return "verify";
    case "ruby":
    case "php":
    case "lua":
    case "luajit":
    case "elixir":
    case "mix":
      if (args.length === 0 || args.includes("-v")) return "other";
      return "verify";
    case "perl": {
      if (args.some((a) => /^-[A-Za-z]*i/.test(a) || a === "--in-place")) return "mutation";
      if (args.length === 0 || args.includes("-v")) return "other";
      return args.some((a) => a === "-e" || a === "-E" || !a.startsWith("-")) ? "verify" : "other";
    }
    case "prettier": {
      if (args.some((a) => a === "--write" || a === "-w")) return "mutation";
      if (args.some((a) => a === "--check" || a === "-c" || a === "--list-different" || a === "-l")) return "verify";
      return "other";
    }
    case "eslint":
    case "stylelint": {
      if (args.includes("--fix")) return "mutation";
      if (args.some((a) => a === "-o" || a === "--output-file" || a.startsWith("--output-file=") || /^-[A-Za-z]*o\S/.test(a))) return "mutation";
      if (args.includes("--print-config")) return "other";
      return nonFlag.length ? "verify" : "other";
    }
    case "biome": {
      if (args.some((a) => a === "--write" || a === "--apply" || a === "--apply-unsafe")) return "mutation";
      const sub = firstPositional(args, new Set());
      if (["check", "ci", "lint"].includes(sub)) return "verify";
      if (sub === "format") return args.includes("--check") ? "verify" : "other";
      return "other";
    }
    case "black": {
      if (args.includes("--check")) return "verify";
      if (args.includes("--diff")) return "other";
      return nonFlag.length ? "mutation" : "other";
    }
    case "isort": {
      if (args.some((a) => a === "--check" || a === "--check-only")) return "verify";
      if (args.includes("--diff")) return "other";
      return nonFlag.length ? "mutation" : "other";
    }
    case "gofmt":
      return args.some((a) => a === "-w") ? "mutation" : "other";
    case "clang-format": {
      if (args.some((a) => a === "-i")) return "mutation";
      if (args.some((a) => a === "--dry-run" || a === "-n")) return "verify";
      return "other";
    }
    case "rustfmt": {
      if (args.includes("--check")) return "verify";
      return nonFlag.length ? "mutation" : "other";
    }
    case "go": {
      const sub = firstPositional(args, new Set(["-C", "-modfile"]));
      if (!sub) return "other";
      if (["test", "build", "vet", "run"].includes(sub)) return "verify";
      if (["clean", "install", "fmt", "generate"].includes(sub)) return "mutation";
      if (sub === "mod") {
        const act = firstPositional(args.slice(args.indexOf("mod") + 1), new Set());
        return ["tidy", "download", "vendor"].includes(act) ? "mutation" : "other";
      }
      return "other";
    }
    case "deno": {
      const sub = firstPositional(args, new Set(["--config", "-c", "--import-map", "--lock", "--env-file", "--cert", "--location", "--ext", "--seed"]));
      if (!sub) return "other";
      if (sub === "fmt") return args.some((a) => a === "--check" || a.startsWith("--check=") || a === "--check-formatting") ? "verify" : "mutation";
      if (sub === "lint") return args.includes("--fix") ? "mutation" : "verify";
      if (sub === "task") {
        const afterTask = args.slice(args.indexOf(sub) + 1);
        return afterTask.some((a) => !a.startsWith("-")) ? "verify" : "other";
      }
      if (["test", "bench", "check", "run", "eval", "doc", "info"].includes(sub)) return "verify";
      if (["install", "add", "remove", "uninstall", "upgrade", "cache", "clean", "compile", "bundle"].includes(sub)) return "mutation";
      return "other";
    }
    case "ruff": {
      const sub = firstPositional(args, new Set(["--config", "--select", "--ignore", "--extend-select", "--extend-ignore", "--target-version", "--line-length", "-o"]));
      if (!sub) return "other";
      if (sub === "format") return args.includes("--check") ? "verify" : "mutation";
      if (sub === "check" || sub === "lint") return args.includes("--fix") || args.includes("--unsafe-fixes") ? "mutation" : "verify";
      if (sub === "rule" || sub === "config" || sub === "linter" || sub === "formatter" || sub === "version") return "other";
      return "verify";
    }
    case "cargo":
    case "cargo-clippy": {
      const cargs = args[0]?.startsWith("+") ? args.slice(1) : args;
      const sub = firstPositional(
        cargs,
        new Set(["--manifest-path", "-p", "--package", "--features", "-F", "--target", "--profile", "-j", "--jobs", "--color", "--config", "-Z", "--bin", "--example", "--test", "--bench", "--message-format"]),
      );
      if (!sub) return "other";
      if (args.includes("--fix")) return "mutation";
      if (["test", "build", "check", "clippy", "bench", "doc"].includes(sub)) return "verify";
      if (sub === "fmt") return args.includes("--check") ? "verify" : "mutation";
      if (["clean", "install", "uninstall", "publish", "add", "remove", "update", "fix", "generate"].includes(sub)) return "mutation";
      return "other";
    }
    case "dotnet": {
      const sub = firstPositional(args, new Set(["--project", "-p", "--solution", "-s", "--verbosity", "-v", "--framework", "-f", "--runtime", "-r", "--configfile"]));
      if (["add", "remove", "publish", "pack", "clean"].includes(sub)) return "mutation";
      return sub ? "verify" : "other";
    }
    case "mvn":
    case "mvnw":
    case "gradle":
    case "gradlew": {
      const sub = firstPositional(args, new Set(["-f", "--file", "-p", "--project-dir", "-s", "--settings"]));
      if (["deploy", "publish", "uploadArchives"].includes(sub)) return "mutation";
      return "verify";
    }
    case "cmake": {
      if (args.includes("--install")) return "mutation";
      return "verify";
    }
    case "ninja": {
      const tIdx = args.indexOf("-t");
      if (tIdx >= 0 && args[tIdx + 1] === "clean") return "mutation";
      return "verify";
    }
    case "jest":
    case "vitest":
    case "playwright":
    case "cypress": {
      if (hasSnapshotUpdateFlag(args)) return "mutation";
      return "verify";
    }
    case "make": {
      const targets = args.filter((a, i) => {
        if (a.startsWith("-")) return false;
        const prev = args[i - 1];
        return !(prev && ["-C", "-f", "-I", "-o", "-W", "--directory", "--file", "--makefile", "--include-dir", "--old-file", "--what-if"].includes(prev));
      });
      const mut = new Set(["clean", "distclean", "mrproper", "mostlyclean", "realclean", "install", "uninstall", "install-strip"]);
      if (targets.some((t) => mut.has(t.toLowerCase()))) return "mutation";
      return targets.length ? "verify" : "other";
    }
    case "just":
    case "task":
    case "mise": {
      if (args.some((a) => a === "--list" || a === "-l" || a === "--summary" || a === "--show")) return "other";
      const target = firstPositional(args, new Set(["-f", "--justfile", "-d", "--working-directory", "--set", "--shell", "--color", "--dotenv-path", "-t", "--output"]));
      if (target && ["clean", "install", "uninstall", "publish", "deploy"].includes(target.toLowerCase())) return "mutation";
      return target ? "verify" : "other";
    }
    default:
      break;
  }
  if (VERIFIERS.has(base)) {
    if (args.length === 0) return TEST_RUNNER_EMPTY.has(base) ? "verify" : "other";
    return "verify";
  }
  return null;
}

function npxTarget(tokens: string[]): string[] {
  return targetAfter(tokens, 1);
}

function segmentVerdict(tokens: string[], depth = 0): SegmentVerdict {
  const t = stripPrefixes(tokens);
  if (!t.length) return "other";
  const word = t[0];
  const base = baseName(word);
  const args = t.slice(1);
  if (base === "git") return gitVerdict(args);
  if (SHELLS.has(base)) {
    const cIdx = t.findIndex((a, i) => i > 0 && (a === "-c" || /^-[A-Za-z]*c[A-Za-z]*$/.test(a)));
    if (cIdx >= 0 && t[cIdx + 1] !== undefined) {
      if (depth > 6) return "other";
      return commandVerdict(t[cIdx + 1], depth + 1).verdict;
    }
    const hereIdx = t.findIndex((a) => a === "<<<");
    if (hereIdx >= 0 && t[hereIdx + 1] !== undefined) {
      if (depth > 6) return "other";
      return commandVerdict(t[hereIdx + 1], depth + 1).verdict;
    }
    if (asksForInfo(args)) return "other";
    const scriptArgs = args.filter((a) => !a.startsWith("-") && !a.startsWith("<") && !a.startsWith(">") && !/^\d*[<>]/.test(a));
    return scriptArgs.length ? "verify" : "other";
  }
  if (base === "eval") {
    if (!args.length || depth > 6) return "other";
    return commandVerdict(args.join(" "), depth + 1).verdict;
  }
  if (base === "trap") {
    if (!args.length || depth > 6) return "other";
    return commandVerdict(args[0], depth + 1).verdict;
  }
  if (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") {
    const idx = positionalIndex(t, PACKAGE_FLAG_VALUES);
    if (idx < 0) return "other";
    const sub = t[idx];
    if (asksForInfo(t.slice(1))) return "other";
    if (sub === "pack" || sub === "dedupe") {
      return t.some((a) => a === "--dry-run") ? "verify" : "mutation";
    }
    if (sub === "audit") {
      const rest = targetAfter(t, idx + 1);
      return t.includes("--fix") || rest[0] === "fix" ? "mutation" : "verify";
    }
    if (sub === "run" || sub === "run-script") {
      const rest = targetAfter(t, idx + 1);
      if (!rest.length) return "other";
      return hasSnapshotUpdateFlag(args) ? "mutation" : "verify";
    }
    if ((sub === "test" || sub === "t") && hasSnapshotUpdateFlag(args)) return "mutation";
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    if (PACKAGE_INSPECTION.has(sub)) return "other";
    if (sub === "exec" || sub === "x" || sub === "dlx") {
      if (depth > 6) return "other";
      const rest = targetAfter(t, idx + 1);
      return rest.length ? segmentVerdict(rest, depth + 1) : "other";
    }
    if (PACKAGE_CHECKS.has(sub)) return "verify";
    // pnpm/yarn/bun allow a bare script name (pnpm lint, yarn build); npm needs run-script.
    if (hasSnapshotUpdateFlag(args)) return "mutation";
    return base === "npm" ? "other" : "verify";
  }
  if (base === "npx" || base === "pnpx" || base === "bunx") {
    if (depth > 6) return "other";
    const rest = npxTarget(t);
    return rest.length ? segmentVerdict(rest, depth + 1) : "other";
  }
  if (base === "pacman" || base === "yay") {
    if (args.some((a) => a === "--sync" || (a === "-S") || (/^-[A-Za-z]+$/.test(a) && a.includes("S") && !a.includes("s")))) return "mutation";
    return "other";
  }
  if (["pip", "pip3", "apt", "apt-get", "dnf", "brew"].includes(base)) {
    const sub = packageSubcommand(t);
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    return "other";
  }
  if (base === "tar" || base === "bsdtar") {
    const mutFlag = args.some((a) => {
      if (a.startsWith("--")) {
        return ["--create", "--extract", "--get", "--append", "--update", "--delete", "--concatenate"].includes(a);
      }
      return /^-[A-Za-z]*[xcruA]/.test(a);
    });
    const oldStyle = args.length > 0 && !args[0].startsWith("-") && /^[A-Za-z]+$/.test(args[0]) && /[xcruA]/.test(args[0]);
    return mutFlag || oldStyle ? "mutation" : "other";
  }
  if (base === "7z" || base === "7za" || base === "7zz") {
    const sub = firstPositional(args, new Set());
    return ["x", "e", "a", "u"].includes(sub) ? "mutation" : "other";
  }
  if (base === "find") {
    if (args.some((a) => ["-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprintf", "-fls"].includes(a))) return "mutation";
    return "other";
  }
  if (base === "fd") {
    if (args.some((a) => ["-x", "--exec", "-X", "--exec-batch"].includes(a))) return "mutation";
    return "other";
  }
  if (base === "curl") {
    const writesFile = (v: string | undefined) => v !== undefined && v !== "" && v !== "-" && v !== "/dev/null";
    let hasOutput = false;
    for (let i = 0; i < args.length && !hasOutput; i++) {
      const a = args[i];
      const next = args[i + 1];
      if (a === "-o" || a === "-O" || a === "--output" || a === "--remote-name" || a === "--output-dir" || a === "--trace" || a === "--trace-ascii" || a === "--trace-config" || a === "--upload-file" || a === "-T") hasOutput = true;
      else if (a.startsWith("--output=") || a.startsWith("--output-dir=") || a.startsWith("--trace=") || a.startsWith("--trace-ascii=") || a.startsWith("--trace-config=") || a.startsWith("--upload-file=")) hasOutput = true;
      else if (a === "--dump-header" || a === "-D") hasOutput = writesFile(next);
      else if (a.startsWith("--dump-header=")) hasOutput = writesFile(a.slice("--dump-header=".length));
      else if (a === "--cookie-jar" || a === "-c") hasOutput = writesFile(next);
      else if (a.startsWith("--cookie-jar=")) hasOutput = writesFile(a.slice("--cookie-jar=".length));
      else if (/^-[A-Za-z]+$/.test(a) && (a.includes("o") || a.includes("O"))) hasOutput = true;
      else if (/^-[A-Za-z]*o\S/.test(a) && !a.endsWith("/dev/null") && a.slice(a.indexOf("o") + 1) !== "-") hasOutput = true;
      else if (/^-[A-Za-z]*D\S/.test(a)) hasOutput = writesFile(a.slice(a.indexOf("D") + 1));
      else if (/^-[A-Za-z]*c$/.test(a) && a !== "-c") hasOutput = writesFile(next);
      else if (/^-[A-Za-z]*c\S/.test(a)) hasOutput = writesFile(a.slice(a.indexOf("c") + 1));
    }
    if (hasOutput) return "mutation";
    const mIdx = args.findIndex((a) => a === "-X" || a === "--request");
    const method = mIdx >= 0 ? args[mIdx + 1] : args.find((a) => a.startsWith("--request="))?.slice("--request=".length);
    if (method && method !== "GET" && method !== "HEAD") return "mutation";
    if (args.some((a) => a === "-d" || a === "--data" || a.startsWith("--data=") || a === "-F" || a === "--form" || a.startsWith("--form="))) return "mutation";
    const fails = args.some((a) => a === "--fail" || a === "--fail-with-body" || (/^-[A-Za-z]+$/.test(a) && a.includes("f")));
    return fails ? "verify" : "other";
  }
  if (base === "wget") {
    if (args.includes("--spider")) return "verify";
    let hasOutputFlag = false;
    let outputDash = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === "-O" || a === "--output-document") {
        hasOutputFlag = true;
        if (args[i + 1] === "-") outputDash = true;
      } else if (/^-[A-Za-z]*O/.test(a)) {
        hasOutputFlag = true;
        if (/O-/.test(a)) outputDash = true;
      }
    }
    if (hasOutputFlag && outputDash) return "other";
    return "mutation";
  }
  if (base === "sed") {
    return args.some((a) => /^-[A-Za-z]*i/.test(a) || a.startsWith("--in-place")) ? "mutation" : "other";
  }
  if (base === "awk" || base === "gawk" || base === "mawk" || base === "nawk") {
    const inplace = args.some((a, i) => a === "--inplace" || a.startsWith("--inplace=") || (a === "-i" && args[i + 1] === "inplace") || (/^-i/.test(a) && a.includes("inplace")));
    const program = args.join(" ");
    if (inplace || /\bsystem\s*\(/.test(program) || /\bprint[f]?\s*>/.test(program)) return "mutation";
    return "other";
  }
  if (base === "yq") {
    return args.some((a) => a === "-i" || a === "--in-place" || a.startsWith("--in-place=") || /^-[A-Za-z]*i/.test(a)) ? "mutation" : "other";
  }
  if (base === "gem") {
    const sub = firstPositional(args, new Set(["--user-install", "-i", "--install-dir", "--bindir"]));
    return sub === "install" || sub === "update" ? "mutation" : "other";
  }
  if (base === "bundle") {
    const sub = firstPositional(args, new Set());
    if (sub === "exec") {
      const rest = args.slice(args.indexOf("exec") + 1);
      return rest.length ? segmentVerdict(rest, depth + 1) : "other";
    }
    return ["install", "add", "update", "remove"].includes(sub) ? "mutation" : "other";
  }
  if (base === "composer") {
    const sub = firstPositional(args, new Set());
    return ["install", "require", "remove", "update", "create-project"].includes(sub) ? "mutation" : "other";
  }
  if (base === "helm") {
    const sub = firstPositional(args, new Set());
    return ["install", "upgrade", "uninstall", "delete"].includes(sub) ? "mutation" : "other";
  }
  if (base === "kubectl") {
    const sub = firstPositional(args, new Set());
    return ["apply", "create", "delete", "replace", "patch", "scale", "rollout", "exec", "port-forward", "cp"].includes(sub) ? "mutation" : "other";
  }
  if (base === "docker" || base === "docker-compose" || base === "podman") {
    const subs = args.filter((a) => !a.startsWith("-"));
    const mutating = ["up", "down", "build", "run", "rm", "restart", "stop", "start", "kill", "pull", "push", "exec", "create", "tag", "rmi", "load", "commit", "cp"];
    const act = base === "docker-compose" ? subs[0] : subs[1] === undefined && subs[0] === "compose" ? "" : subs[0] === "compose" ? subs[1] : subs[0];
    return mutating.includes(act || "") ? "mutation" : "other";
  }
  if (base === "test" || base === "[") return "verify";
  if (MUTATION_WORDS.has(base)) return "mutation";
  const known = knownVerifier(base, args, depth);
  if (known) return known;
  if (INSPECTION_WORDS.has(base)) return "other";
  if (word.startsWith("./") || word.startsWith("../") || word.startsWith("/")) {
    if (/(test|check|verify|build|lint|typecheck|spec|ci)/i.test(base)) return "verify";
  }
  return "other";
}

function extractEmbeddedCommands(command: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (ch === "\\" && i + 1 < command.length) {
      i++;
      continue;
    }
    if (ch === "'") {
      i++;
      while (i < command.length && command[i] !== "'") i++;
      continue;
    }
    if (ch === "$" && command[i + 1] === "(") {
      let depth = 1;
      let j = i + 2;
      let inner = "";
      let quote: string | null = null;
      while (j < command.length && depth > 0) {
        const c = command[j];
        if (quote) {
          if (c === "\\" && quote === '"' && j + 1 < command.length) {
            inner += c + command[++j];
            j++;
            continue;
          }
          if (c === quote) quote = null;
          inner += c;
          j++;
          continue;
        }
        if (c === "'" || c === '"') {
          quote = c;
          inner += c;
          j++;
          continue;
        }
        if (c === "(") depth++;
        else if (c === ")") {
          depth--;
          if (depth === 0) break;
        }
        inner += c;
        j++;
      }
      if (inner.trim()) out.push(inner);
      i = j;
      continue;
    }
    if (ch === "`") {
      let j = i + 1;
      let inner = "";
      while (j < command.length && command[j] !== "`") {
        if (command[j] === "\\" && j + 1 < command.length) {
          inner += command[j] + command[j + 1];
          j += 2;
          continue;
        }
        inner += command[j++];
      }
      if (inner.trim()) out.push(inner);
      i = j;
      continue;
    }
  }
  return out;
}

function commandVerdict(command: string, depth = 0): { verdict: SegmentVerdict; sawVerify: boolean } {
  const text = String(command || "").trim();
  if (!text) return { verdict: "other", sawVerify: false };
  // || and pipelines take their exit status from a later command, so a passing
  // whole-command exit cannot prove the verify segment passed.
  if (/\|\|/.test(text) || /[^|]\|(?![|&])/.test(text) || text.startsWith("|")) {
    return { verdict: "other", sawVerify: false };
  }
  let sawVerify = false;
  if (/\$\(\s*shell[\s)]/.test(text)) return { verdict: "mutation", sawVerify };
  if (depth <= 6) {
    for (const inner of extractEmbeddedCommands(text)) {
      const embedded = commandVerdict(inner, depth + 1);
      if (embedded.verdict === "mutation") return { verdict: "mutation", sawVerify };
      if (embedded.verdict === "verify") sawVerify = true;
    }
  }
  const { segments, mutatingRedirect, heredocBodies } = splitShell(text);
  if (mutatingRedirect) return { verdict: "mutation", sawVerify };
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i].trim();
    if (!seg) continue;
    const tokens = tokenizeSegment(seg);
    const verdict = segmentVerdict(tokens, depth);
    if (verdict === "mutation") return { verdict: "mutation", sawVerify };
    if (verdict === "verify" && !seg.startsWith("!")) sawVerify = true;
    const stripped = stripPrefixes(tokens);
    const base = stripped.length ? baseName(stripped[0]) : "";
    if (SHELLS.has(base)) {
      for (const doc of heredocBodies) {
        if (doc.segmentIndex !== i) continue;
        if (depth > 6) continue;
        const inner = commandVerdict(doc.body, depth + 1);
        if (inner.verdict === "mutation") return { verdict: "mutation", sawVerify };
        if (inner.verdict === "verify") sawVerify = true;
      }
    }
  }
  return { verdict: sawVerify ? "verify" : "other", sawVerify };
}

/** True when a shell command verifies the workspace (test, build, lint, typecheck, script, assertion). */
export function isCheckCommand(command: string): boolean {
  return commandVerdict(command).verdict === "verify";
}

/** True when a shell command changes files or state (redirection, rm/mv/cp, package install, ...). */
export function isMutatingCommand(command: string): boolean {
  return commandVerdict(command).verdict === "mutation";
}

/** True when a tool result counts as a receipt check (an execute tool running a verification command). */
export function isCheckTool(tool: ToolState): boolean {
  if (!isExecuteTool(tool)) return false;
  const command = toolCommand(tool.rawInput);
  if (!command.trim()) {
    // Non-shell execute tools without a command field only count when their name says they verify.
    return /(test|check|verify|build|lint|typecheck|spec)/i.test(String(tool.name || ""));
  }
  return isCheckCommand(command);
}

export { isSecretWorkspacePath } from "./util.ts";

export const MAX_PROMPT_IMAGES = 4;
export const MAX_PROMPT_IMAGE_BYTES = 4 * 1024 * 1024;
const PROMPT_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

/** Validate and normalise prompt image attachments (base64 data, allowed mime types, bounded size). */
export function normalizePromptImages(raw: unknown): PromptImage[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error("images must be an array");
  if (raw.length > MAX_PROMPT_IMAGES) throw new Error("At most " + MAX_PROMPT_IMAGES + " images per prompt");
  const out: PromptImage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("Each image must be an object");
    const rec = item as Record<string, unknown>;
    const mimeType = String(rec.mimeType ?? rec.mime ?? "").toLowerCase();
    if (!PROMPT_IMAGE_TYPES.has(mimeType)) throw new Error("Unsupported image type: " + (mimeType || "unknown"));
    const data = String(rec.data ?? "").replace(/\s+/g, "");
    if (!data) throw new Error("Image is missing data");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length % 4 !== 0) throw new Error("Image data must be base64");
    const bytes = Buffer.byteLength(data, "base64");
    if (bytes <= 0) throw new Error("Image data is empty");
    if (bytes > MAX_PROMPT_IMAGE_BYTES) throw new Error("Image is larger than " + Math.round(MAX_PROMPT_IMAGE_BYTES / (1024 * 1024)) + " MB");
    if (bytes > 0) {
      const image: PromptImage = { mimeType, data };
      if (typeof rec.name === "string" && rec.name.trim()) image.name = rec.name.trim().slice(0, 120);
      out.push(image);
    }
  }
  return out;
}

export function outputText(rawOutput: unknown, content: unknown[] | undefined): string {
  const parts: string[] = [];
  if (typeof rawOutput === "string") parts.push(rawOutput);
  else if (rawOutput && typeof rawOutput === "object") {
    const r = rawOutput as Record<string, unknown>;
    for (const k of ["stdout", "stderr", "output", "text"]) {
      if (typeof r[k] === "string") parts.push(r[k] as string);
    }
  }
  if (Array.isArray(content)) {
    for (const item of content) {
      const rec = item as Record<string, any> | null;
      if (rec && rec.type === "content" && rec.content && typeof rec.content.text === "string") parts.push(rec.content.text);
      if (rec && rec.type === "text" && typeof rec.text === "string") parts.push(rec.text);
    }
  }
  return parts.join("\n");
}

/** Parse a terminal status line from the last non-empty line of tool output text (not prose in stdout). */
export function reportedExitFromText(text: string): { code: number | null; nonZero: boolean } {
  const lines = String(text || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { code: null, nonZero: false };
  const line = lines[lines.length - 1];
  let m = /^(?:EXIT_CODE|exit_code)\s*=\s*(-?\d+)$/.exec(line);
  if (!m) {
    m = /^(?:(?:the\s+)?(?:command|process)\s+)?(?:exit(?:ed)?|finished|returned)(?:\s+with)?(?:\s+(?:exit|return))?(?:\s+(?:code|status))?\s*[:=]?\s*(-?\d+)$/i.exec(line);
  }
  if (m) {
    const n = Number(m[1]);
    return { code: Number.isFinite(n) ? n : null, nonZero: false };
  }
  m = /^(?:(?:the\s+)?(?:command|process)\s+)?(?:exit(?:ed)?|finished|returned)(?:\s+with)?\s+(?:a\s+)?non-?zero(?:\s+(?:exit|return))?(?:\s+(?:status|code))?\s*[:=]?\s*(-?\d+)?$/i.exec(line);
  if (m) {
    const n = m[1] !== undefined ? Number(m[1]) : null;
    return { code: n !== null && Number.isFinite(n) ? n : null, nonZero: true };
  }
  return { code: null, nonZero: false };
}

export function extractExitCode(tool: ToolState): number | null {
  const out = tool.rawOutput;
  if (typeof out === "number" && Number.isFinite(out)) return out;
  if (out && typeof out === "object") {
    const r = out as Record<string, unknown>;
    for (const k of ["exit_code", "exitCode", "exit_status", "exitStatus", "returncode", "return_code"]) {
      if (typeof r[k] === "number") return r[k] as number;
    }
  }
  return reportedExitFromText(outputText(out, tool.content)).code;
}

export function extractPassed(tool: ToolState, exitCode: number | null): boolean {
  if (tool.status !== "completed") return false;
  if (exitCode !== null) return exitCode === 0;
  const out = tool.rawOutput;
  if (out && typeof out === "object") {
    const r = out as Record<string, unknown>;
    if (typeof r.success === "boolean") return r.success;
    if (typeof r.ok === "boolean") return r.ok;
    if (r.timed_out === true || r.timedOut === true) return false;
  }
  // fx's ACP shell result may carry a terminal status line at the end of its text; trust only that line.
  const reported = reportedExitFromText(outputText(out, tool.content));
  if (reported.nonZero) return false;
  if (reported.code !== null) return reported.code === 0;
  return true;
}

export const MAX_TOOL_TEXT = 200_000;

function capOneString(s: string, max: number, tail: boolean): string {
  if (s.length <= max) return s;
  const marker = "…[Fleet IDE truncated " + (s.length - max) + " characters]…";
  return tail ? marker + s.slice(s.length - max) : s.slice(0, max) + marker;
}

/** Bound agent-supplied tool text retained, persisted and broadcast by the daemon. Inputs keep
 *  their head (first lines matter); outputs keep their tail (exit status is read from the end). */
export function capToolStrings(value: unknown, max: number = MAX_TOOL_TEXT, tail = true, depth = 0): unknown {
  if (typeof value === "string") return max > 0 ? capOneString(value, max, tail) : value;
  if (depth >= 6) return value;
  if (Array.isArray(value)) return value.map((v) => capToolStrings(v, max, tail, depth + 1));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = capToolStrings(v, max, tail, depth + 1);
    }
    return out;
  }
  return value;
}
