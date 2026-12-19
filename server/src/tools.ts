import path from "node:path";
import { toolCommand } from "./diff.ts";
import type { PermissionOption, ToolState } from "./types.ts";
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
// verification passed after the last edit — not that `cat`, `ls` or `git status` exited 0.
const INSPECTION_WORDS = new Set([
  "cat", "head", "tail", "less", "more", "ls", "ll", "la", "dir", "tree", "find", "fd", "pwd",
  "echo", "printf", "true", "false", ":", "sleep", "date", "uname", "whoami", "id", "which",
  "whereis", "type", "command", "env", "printenv", "export", "set", "unset", "cd", "pushd",
  "popd", "wc", "stat", "file", "du", "df", "lsblk", "ps", "top", "free", "uptime", "nl", "cut",
  "sort", "uniq", "tr", "column", "clear", "history", "alias", "grep", "egrep", "fgrep", "rg",
  "ag", "ack", "awk", "gawk", "mawk", "sed", "diff", "cmp", "comm", "join", "paste", "fold",
  "fmt", "rev", "tac", "strings", "xxd", "hexdump", "od", "base64", "md5sum", "sha1sum",
  "sha256sum", "realpath", "readlink", "dirname", "basename", "hostname", "locale", "tty",
  "stty", "ulimit", "umask", "wait", "jobs", "bg", "fg",
]);

const MUTATION_WORDS = new Set([
  "rm", "rmdir", "mv", "cp", "ln", "touch", "mkdir", "chmod", "chown", "chgrp", "dd", "truncate",
  "tee", "install", "patch", "mkfifo", "mknod", "shred", "unlink", "rsync", "scp", "ssh", "tar",
  "zip", "unzip", "gzip", "gunzip",
]);

const PACKAGE_MUTATIONS = new Set([
  "install", "i", "ci", "add", "remove", "rm", "uninstall", "update", "up", "upgrade", "publish",
  "link", "unlink", "init", "version",
]);

const PACKAGE_CHECKS = new Set(["test", "t", "run", "run-script", "exec", "x", "dlx", "audit", "pack", "dedupe"]);
const PACKAGE_INSPECTION = new Set([
  "ls", "list", "why", "outdated", "view", "info", "show", "search", "help", "whoami", "login",
  "logout", "owner", "ping", "root", "bin", "prefix", "doctor", "fund", "explain", "config",
  "cache", "team", "token", "profile", "repo", "star", "stars", "bugs", "docs", "home",
]);

function splitShell(command: string): { segments: string[]; mutatingRedirect: boolean } {
  const segments: string[] = [];
  let cur = "";
  let quote: string | null = null;
  let mutatingRedirect = false;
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
    if (ch === ";" || ch === "\n") {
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
      while (j < command.length && /\s/.test(command[j])) j++;
      if (command[j] !== "&") {
        let target = "";
        while (j < command.length && !/[\s;|&]/.test(command[j])) {
          target += command[j++];
        }
        if (target && !/^\/dev\/(null|stdout|stderr)$/.test(target)) mutatingRedirect = true;
      }
      cur += ch;
      continue;
    }
    cur += ch;
  }
  segments.push(cur);
  return { segments: segments.map((s) => s.trim()).filter(Boolean), mutatingRedirect };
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
    if (first === "!") {
      t.shift();
      continue;
    }
    if (first === "time" || first === "nohup" || first === "stdbuf") {
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    if (first === "env") {
      t.shift();
      while (t.length && (t[0].startsWith("-") || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t[0]))) t.shift();
      continue;
    }
    if (first === "timeout") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag && /^-[sk]$/.test(flag)) t.shift();
      }
      t.shift();
      continue;
    }
    if (first === "nice") {
      t.shift();
      while (t.length && t[0].startsWith("-")) {
        const flag = t.shift();
        if (flag === "-n") t.shift();
      }
      continue;
    }
    if (first === "command") {
      if (t[1] === "-v" || t[1] === "-V") return [];
      t.shift();
      while (t.length && t[0].startsWith("-")) t.shift();
      continue;
    }
    break;
  }
  return t;
}

function gitIsVerification(args: string[]): boolean {
  let i = 0;
  while (i < args.length) {
    const a = args[i];
    if (a === "-C" || a === "-c" || a === "--git-dir" || a === "--work-tree") {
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
  if (!sub) return false;
  // Only git diff in error-checking mode verifies anything; status/log/show/diff are inspection.
  if (sub === "diff") return args.slice(i + 1).some((a) => a === "--check" || a === "--exit-code");
  return false;
}

type SegmentVerdict = "verify" | "other" | "mutation";

function segmentVerdict(tokens: string[]): SegmentVerdict {
  const t = stripPrefixes(tokens);
  if (!t.length) return "other";
  const word = t[0];
  const base = word.includes("/") ? word.slice(word.lastIndexOf("/") + 1) : word;
  if (base === "git") return gitIsVerification(t.slice(1)) ? "verify" : "other";
  if (base === "npm" || base === "pnpm" || base === "yarn" || base === "bun") {
    const sub = t.slice(1).find((x) => !x.startsWith("-")) || "";
    if (!sub) return "other";
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    if (PACKAGE_INSPECTION.has(sub)) return "other";
    if (PACKAGE_CHECKS.has(sub)) return "verify";
    // pnpm/yarn/bun allow a bare script name (pnpm lint, yarn build); npm needs run-script.
    return base === "npm" ? "other" : "verify";
  }
  if (base === "npx" || base === "pnpx" || base === "bunx") return "verify";
  if (["pip", "pip3", "apt", "apt-get", "pacman", "yay", "dnf", "brew"].includes(base)) {
    const sub = t.slice(1).find((x) => !x.startsWith("-")) || "";
    if (PACKAGE_MUTATIONS.has(sub)) return "mutation";
    return "other";
  }
  if (MUTATION_WORDS.has(base)) return "mutation";
  if (base === "sed" && t.slice(1).some((a) => a === "-i" || a.startsWith("-i") || a === "--in-place")) return "mutation";
  if (base === "curl" || base === "wget") {
    if (t.slice(1).some((a) => a === "-o" || a === "-O" || a === "--output" || a === "--output-document")) return "mutation";
    return "verify";
  }
  if (INSPECTION_WORDS.has(base)) return "other";
  return "verify";
}

/** True when a shell command verifies the workspace (test, build, lint, typecheck, script, assertion). */
export function isCheckCommand(command: string): boolean {
  const text = String(command || "").trim();
  if (!text) return false;
  const { segments, mutatingRedirect } = splitShell(text);
  if (mutatingRedirect) return false;
  let sawVerify = false;
  for (const seg of segments) {
    const verdict = segmentVerdict(tokenizeSegment(seg));
    if (verdict === "mutation") return false;
    if (verdict === "verify") sawVerify = true;
  }
  return sawVerify;
}

/** True when a shell command changes files or state (redirection, rm/mv/cp, package install, ...). */
export function isMutatingCommand(command: string): boolean {
  const text = String(command || "").trim();
  if (!text) return false;
  const { segments, mutatingRedirect } = splitShell(text);
  if (mutatingRedirect) return true;
  return segments.some((seg) => segmentVerdict(tokenizeSegment(seg)) === "mutation");
}

/** True when a tool result counts as a receipt check (an execute tool running a verification command). */
export function isCheckTool(tool: ToolState): boolean {
  if (!isExecuteTool(tool)) return false;
  const command = toolCommand(tool.rawInput);
  if (!command.trim()) {
    // Non-shell execute tools without a command field only count when their name says they verify.
    return /(test|check|verify|build|lint|typecheck|spec)/i.test(String(tool.name || "") + " " + String(tool.title || ""));
  }
  return isCheckCommand(command);
}

const SECRET_DIRS = new Set([
  ".ssh", ".gnupg", ".aws", ".kube", ".docker", ".talos-wallet", ".bifrost", ".mahoraga-backup",
  ".hermes", ".password-store",
]);
const SECRET_FILES = new Set([
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", ".netrc", "credentials.json", ".npmrc", ".pypirc",
  ".git-credentials", ".htpasswd",
]);
const SECRET_EXT = /\.(pem|key|p12|pfx|jks|keystore)$/i;

// owner(2026-12-14): "Never read, copy, print or delete .env files, credential files, keys, tokens, credential
// or wallet stores or private databases." The client fs API stays inside the workspace; this keeps the agent from
// reading secret files the preview route already hides.
export function isSecretWorkspacePath(projectRoot: string, absPath: string): boolean {
  const rel = path.relative(projectRoot, absPath);
  const parts = rel.split(path.sep).filter(Boolean);
  for (const seg of parts) {
    const lower = seg.toLowerCase();
    if (lower === ".env" || lower.startsWith(".env")) return true;
    if (SECRET_DIRS.has(lower)) return true;
  }
  const base = (parts[parts.length - 1] || "").toLowerCase();
  if (SECRET_FILES.has(base)) return true;
  if (SECRET_EXT.test(base)) return true;
  return false;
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

export function extractExitCode(tool: ToolState): number | null {
  const out = tool.rawOutput;
  if (typeof out === "number" && Number.isFinite(out)) return out;
  if (out && typeof out === "object") {
    const r = out as Record<string, unknown>;
    for (const k of ["exit_code", "exitCode", "exit_status", "exitStatus", "returncode", "return_code"]) {
      if (typeof r[k] === "number") return r[k] as number;
    }
  }
  const text = outputText(out, tool.content);
  let m = /EXIT_CODE=(-?\d+)/.exec(text);
  if (m) return Number(m[1]);
  m = /\bexit(?:ed)?(?:\s+code|\s+status)?[:\s]+(-?\d+)/i.exec(text);
  if (m) return Number(m[1]);
  return null;
}

export function extractPassed(tool: ToolState, exitCode: number | null): boolean {
  if (exitCode !== null) return exitCode === 0;
  const out = tool.rawOutput;
  if (out && typeof out === "object") {
    const r = out as Record<string, unknown>;
    if (typeof r.success === "boolean") return r.success;
    if (typeof r.ok === "boolean") return r.ok;
    if (r.timed_out === true || r.timedOut === true) return false;
  }
  if (tool.status !== "completed") return false;
  // fx's ACP shell result carries the outcome in its text sometimes; a reported non-zero exit is a failure.
  const text = outputText(out, tool.content);
  if (/\b(?:command|process)\s+(?:exited\s+with|returned)\s+(?:a\s+)?non-?zero\b/i.test(text)) return false;
  if (/\bexit(?:ed)?\s+(?:with\s+)?code\s*[:=]?\s*[1-9]\d*\b/i.test(text)) return false;
  return true;
}
