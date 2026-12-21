import fs from "node:fs";
import path from "node:path";
import { toolCommand, toolPaths } from "./diff.ts";
import { shellChainRule } from "./read-only.ts";
import { splitShell, tokenizeSegment } from "./shell-parse.ts";
import { isCheckCommand } from "./shell.ts";
import { isCheckTool, isMutationTool, normalizedToolPath } from "./tools.ts";
import type { PermissionWaiter } from "./tools.ts";
import { resolveWithin } from "./util.ts";
import { parseShellWrite, SHELL_WRITE_REASON, SHELL_WRITE_UNSNAPSHOTTABLE_REASON, shellWriteSnapshotReady } from "./shell-write.ts";
import type { DoorClass, PermissionOption, PolicyAction, ToolState } from "./types.ts";
import type { Runtime, TurnRuntime } from "./engine-types.ts";

export type DoorVerdict = { doorClass: DoorClass; doorReason: string };

const NO_ACTION = "The action was not described, so Stolos cannot classify it as reversible.";
const CREDENTIAL = "Touches credentials; this is a one-way door.";
const CREDENTIAL_TOKENS = [
  ".ssh", ".aws", ".gnupg", ".kube", ".docker/config.json", ".npmrc", ".netrc", ".git-credentials",
  ".env", "credentials", "secret", "id_rsa", "id_ed25519", ".pem", "password", "token", "keychain",
];
const SHELL_CREDENTIAL_TOKENS = [
  "printenv", "gh auth", "aws_secret", "aws_access", "github_token", "gh_token", "api_key",
  "/etc/shadow", "find-generic-password",
];
const PUBLISH_TOKENS = [
  "npm publish", "yarn publish", "pnpm publish", "bun publish", "cargo publish", "twine upload",
  "docker push", "helm push", "gh release create", "vercel deploy", "netlify deploy", "fly deploy",
  "flyctl deploy", "kubectl apply", "kubectl delete", "terraform apply", "terraform destroy",
  "cdk deploy", "sam deploy", "serverless deploy", "firebase deploy", "gcloud deploy",
  "wrangler deploy", "wrangler publish", "npm run deploy", "pnpm deploy", "yarn deploy",
  "docker compose up", "docker-compose up",
];
const EXTERNAL_TOKENS = [
  "curl", "wget", "netcat", "sendmail", "mailx", "mutt", "smtp", "gh api", "gh issue create",
  "gh issue comment", "gh pr create", "gh pr comment", "gh pr merge", "ssh ", "scp ", "sftp ", "rsync ",
];
const MIGRATION_TOKENS = [
  "migrate reset", "migrate:fresh", "migrate:reset", "migrate rollback", "migrate:rollback",
  "db:drop", "db:reset", "dropdb", "drop table", "drop database", "drop schema",
  "flushall", "flushdb", "alembic downgrade", "flyway clean", "liquibase dropall",
];
const DELETE_SHELL_TOKENS = ["rm ", "rmdir", "unlink", "shred", "-delete"];
const UNSAFE_SHELL_OPS = [
  ";", "|", ">", "<", "`", "$(", "&", "--output", "--pre", "--exec", "--eval", "--require", "--loader",
  "--import", "--inspect", " -o ", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprintf", "-fls",
];
const UNSAFE_SHELL_FLAGS = ["--output", "--pre", "--exec", "--eval", "--require", "--loader", "--import", "--inspect", " -o "];
const CHECK_WRAPPERS = new Set(["eval", "bash", "sh", "zsh", "dash", "fish", "source", ".", "command", "env", "xargs", "sudo", "timeout", "nice", "nohup", "exec", "trap"]);
const CHECK_PREFIXES = [
  "node --test", "npm test", "npm run test", "npm run build", "npm run typecheck", "npm run lint",
  "npm run roles", "npm run e2e", "pnpm test", "pnpm build", "pnpm lint", "pnpm typecheck",
  "yarn test", "yarn build", "yarn lint", "yarn typecheck", "bun test", "pytest", "cargo test",
  "cargo build", "cargo check", "go test", "go build", "make test", "make check", "test", "[",
];
const READONLY_PREFIXES = [
  "ls", "pwd", "stat", "cat", "head", "tail", "wc", "rg", "grep", "printf", "echo", "find",
  "git status", "git diff", "git log", "git show", "git branch --list", "node --version", "npm ls",
  "test", "[",
];
const READONLY_SHELL_REASON = "Read-only shell command; approve it one at a time because it is not an edit or check.";
const CD_SYMLINK_REASON = "The command changes into a symlinked folder; cannot confirm it stays inside the workspace.";
const READONLY_ACTION_REASON = "Read-only action; approve it one at a time because it is not an edit or check.";

/** Normalize one policy field for the line protocol: no tabs/newlines, single spaces, bounded. */
export function normalizePolicyField(value: unknown): string {
  return String(value ?? "").replace(/[\t\r\n\0]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 2048);
}

export function normalizeAction(action: PolicyAction): PolicyAction {
  const scope = action.pathScope === "inside" || action.pathScope === "outside" ? action.pathScope : "none";
  const kind = normalizePolicyField(action.kind).toLowerCase();
  const name = normalizePolicyField(action.name).toLowerCase();
  const rawTarget = String(action.target ?? "");
  const isShell = kind === "execute" || name === "shell" || name === "bash" || name === "exec" || name === "run_command" || name === "terminal";
  // A control character can hide a second command after the first safe one; keep it visible to the unsafe-operator rule.
  const unsafeControl = isShell && /[\r\n\t\0]/.test(rawTarget);
  return {
    kind,
    name,
    pathScope: scope,
    target: normalizePolicyField(unsafeControl ? "; " + rawTarget : rawTarget),
  };
}

function hasAny(text: string, tokens: readonly string[]): boolean {
  return tokens.some((t) => text.includes(t));
}

function hasWordPrefix(text: string, prefix: string): boolean {
  if (!text.startsWith(prefix)) return false;
  return text.length === prefix.length || text[prefix.length] === " ";
}

function isShellAction(kind: string, name: string): boolean {
  return kind === "execute" || name === "shell" || name === "bash" || name === "exec" || name === "run_command" || name === "terminal";
}

function checkSegment(tokens: string[]): boolean {
  const first = tokens[0] || "";
  const base = first.includes("/") ? first.slice(first.lastIndexOf("/") + 1) : first;
  if (!base || CHECK_WRAPPERS.has(base)) return false;
  const joined = tokens.join(" ").toLowerCase();
  return CHECK_PREFIXES.some((p) => hasWordPrefix(joined, p));
}

function gitCleanForce(tl: string): boolean {
  for (const piece of tl.split(/[;&|]+/)) {
    const tokens = piece.trim().split(/\s+/).filter(Boolean);
    for (let i = 0; i + 1 < tokens.length; i++) {
      if (tokens[i] !== "git" || tokens[i + 1] !== "clean") continue;
      for (let j = i + 2; j < tokens.length; j++) {
        const tok = tokens[j];
        if (tok === "--force" || /^-[a-z]*f[a-z]*$/.test(tok)) return true;
      }
    }
  }
  return false;
}

function shellVerdict(raw: string, tl: string): DoorVerdict {
  if (hasAny(tl, CREDENTIAL_TOKENS) || hasAny(tl, SHELL_CREDENTIAL_TOKENS)) {
    return { doorClass: "one-way", doorReason: CREDENTIAL };
  }
  if (tl.includes("git push")) {
    const force = hasAny(tl, ["--force", " -f", "--mirror", "--delete", " +"]);
    return force
      ? { doorClass: "one-way", doorReason: "Force-pushes or deletes remote refs; the remote state cannot be undone." }
      : { doorClass: "one-way", doorReason: "Pushes commits to a remote; the remote state cannot be undone." };
  }
  if (hasAny(tl, PUBLISH_TOKENS)) {
    return { doorClass: "one-way", doorReason: "Publishes or deploys; this changes an external system." };
  }
  if (hasAny(tl, EXTERNAL_TOKENS)) {
    return { doorClass: "one-way", doorReason: "Sends data to an external service or message; external state cannot be undone." };
  }
  if (tl.includes("git reset --hard") || gitCleanForce(tl)) {
    return { doorClass: "one-way", doorReason: "Destroys uncommitted local changes; they cannot be restored." };
  }
  if (hasWordPrefix(tl, "truncate")) {
    return { doorClass: "one-way", doorReason: "Truncates or overwrites files; the old contents cannot be restored automatically." };
  }
  if (hasAny(tl, MIGRATION_TOKENS)) {
    return { doorClass: "one-way", doorReason: "Destructive database migration; deleted data cannot be restored." };
  }
  if (hasAny(tl, DELETE_SHELL_TOKENS) || hasWordPrefix(tl, "rm")) {
    return { doorClass: "one-way", doorReason: "Shell delete cannot be undone automatically and may target files outside the workspace." };
  }
  const chain = shellChainRule(raw, checkSegment);
  const simpleTestCheck =
    /^(?:test\s+|\[\s)/.test(raw.trim()) &&
    !/[;&|><`]/.test(raw) &&
    !hasAny(tl, UNSAFE_SHELL_FLAGS) &&
    isCheckCommand(raw);
  if (simpleTestCheck) return { doorClass: "reversible", doorReason: "Runs a check command; no external effect." };
  if (chain && !chain.check) return { doorClass: "read-only", doorReason: "read-only: " + chain.rule };
  if (chain?.check && !hasAny(tl, UNSAFE_SHELL_FLAGS) && isCheckCommand(raw)) {
    return { doorClass: "reversible", doorReason: "Runs a check command; no external effect." };
  }
  if (tl.includes(">") && parseShellWrite(raw)) {
    return { doorClass: "reversible", doorReason: SHELL_WRITE_REASON };
  }
  if (hasAny(tl, UNSAFE_SHELL_OPS)) {
    return { doorClass: "one-way", doorReason: "Shell command cannot be classified as safe and reversible." };
  }
  if (CHECK_PREFIXES.some((p) => hasWordPrefix(tl, p))) {
    return { doorClass: "reversible", doorReason: "Runs a check command; no external effect." };
  }
  if (READONLY_PREFIXES.some((p) => hasWordPrefix(tl, p))) {
    return { doorClass: "one-way", doorReason: READONLY_SHELL_REASON };
  }
  return { doorClass: "one-way", doorReason: "Shell command cannot be classified as safe and reversible." };
}

function shellCdUnsafe(projectPath: string, command: string): boolean {
  let root: string;
  try {
    if (!projectPath || !fs.statSync(projectPath).isDirectory()) return true;
    root = fs.realpathSync(projectPath);
  } catch {
    return true;
  }
  for (const segment of splitShell(command).segments) {
    const tokens = tokenizeSegment(segment);
    if (!tokens.length || tokens[0] !== "cd" || !tokens[1]) continue;
    const dir = tokens[1];
    if (dir.startsWith("/") || /[\x00-\x1f\x7f`$\\*?\[\]{}~]/.test(dir)) return true;
    const abs = path.resolve(root, dir);
    const rel = path.relative(root, abs);
    if (abs !== root && (rel.startsWith("..") || path.isAbsolute(rel))) return true;
    let cur = root;
    for (const seg of rel.split(path.sep).filter(Boolean)) {
      cur = path.join(cur, seg);
      try {
        const st = fs.lstatSync(cur);
        if (st.isSymbolicLink()) return true;
        if (!st.isDirectory()) return false;
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return false;
        return true;
      }
    }
  }
  return false;
}

/** Runtime guard: policy says a shell command is safe; only keep reversible/read-only when symlinks and undo snapshots agree. */
export function runtimeDoorVerdict(
  action: PolicyAction | null | undefined,
  verdict: DoorVerdict,
  projectPath: string | undefined,
  turn: TurnRuntime | null | undefined,
): DoorVerdict {
  if (!action) return verdict;
  if (verdict.doorClass !== "reversible" && verdict.doorClass !== "read-only") return verdict;
  const a = normalizeAction(action);
  if (!isShellAction(a.kind, a.name)) return verdict;
  if (projectPath && shellCdUnsafe(projectPath, a.target)) {
    return { doorClass: "one-way", doorReason: CD_SYMLINK_REASON };
  }
  if (verdict.doorClass !== "reversible") return verdict;
  const write = parseShellWrite(a.target);
  if (!write) return verdict;
  if (!projectPath || !shellWriteSnapshotReady(projectPath, turn, write.targets)) {
    return { doorClass: "one-way", doorReason: SHELL_WRITE_UNSNAPSHOTTABLE_REASON };
  }
  return { doorClass: "reversible", doorReason: SHELL_WRITE_REASON };
}

/** Classify one action as reversible or one-way. Must match core/rattle/policy/policy.rt exactly. */
export function classifyDoorTS(action: PolicyAction | null | undefined): DoorVerdict {
  if (!action) return { doorClass: "one-way", doorReason: NO_ACTION };
  const a = normalizeAction(action);
  const kind = a.kind;
  const name = a.name;
  const scope = a.pathScope;
  const tl = a.target.toLowerCase();
  const isDelete = kind === "delete" || name === "delete" || name === "delete_file" || name === "remove";
  if (isDelete) {
    if (hasAny(tl, CREDENTIAL_TOKENS)) return { doorClass: "one-way", doorReason: CREDENTIAL };
    if (scope === "outside") return { doorClass: "one-way", doorReason: "Deletes outside the workspace; it cannot be undone from Stolos." };
    if (scope === "inside") return { doorClass: "reversible", doorReason: "Deletes a workspace file; a snapshot is saved first." };
    return { doorClass: "one-way", doorReason: "Delete target is unknown; cannot confirm it is inside the workspace." };
  }
  const isMove = kind === "move" || name === "move" || name === "rename" || name === "move_file";
  const isEdit = kind === "edit" || name === "write_file" || name === "write" || name === "edit" || name === "edit_file" || name === "patch" || name === "apply_patch";
  if (isMove || isEdit) {
    if (hasAny(tl, CREDENTIAL_TOKENS)) return { doorClass: "one-way", doorReason: CREDENTIAL };
    if (scope === "outside") return { doorClass: "one-way", doorReason: "Changes files outside the workspace; it cannot be undone from Stolos." };
    if (scope === "inside") {
      return isMove
        ? { doorClass: "reversible", doorReason: "Moves a workspace file; a snapshot is saved first." }
        : { doorClass: "reversible", doorReason: "Edits a workspace file; a snapshot is saved before the write." };
    }
    return { doorClass: "one-way", doorReason: "The file target is unknown; cannot confirm the edit is inside the workspace." };
  }
  if (isShellAction(kind, name)) return shellVerdict(a.target, tl);
  if (kind === "fetch" || name === "fetch" || name === "web_fetch" || name === "http") {
    return { doorClass: "one-way", doorReason: "Uses the network; cannot confirm it is read-only." };
  }
  if (kind === "read" || kind === "search" || kind === "think" || name === "read_file" || name === "search") {
    return { doorClass: "one-way", doorReason: READONLY_ACTION_REASON };
  }
  return { doorClass: "one-way", doorReason: "Action type cannot be classified safely." };
}

export function allowOptionFor(options: PermissionOption[]): PermissionOption | null {
  return (
    options.find((o) => o.kind === "allow_once") ||
    options.find((o) => String(o.kind || "").startsWith("allow")) ||
    options.find((o) => /^allow/i.test(o.optionId || "") || /^\s*allow/i.test((o.optionId || "") + " " + (o.name || ""))) ||
    null
  );
}

/** Build the policy action description for a tool permission request. */
export function buildToolAction(projectPath: string, tool: Pick<ToolState, "kind" | "name" | "title" | "rawInput">): PolicyAction {
  const kind = String(tool.kind || "");
  const name = String(tool.name || "");
  const rel = toolPaths(tool.rawInput);
  const command = toolCommand(tool.rawInput);
  if (isShellAction(kind.toLowerCase(), name.toLowerCase()) || (!rel && command)) {
    return normalizeAction({ kind, name, pathScope: "none", target: command || String(tool.title || name) });
  }
  if (rel) {
    const abs = projectPath ? resolveWithin(projectPath, rel) : null;
    return normalizeAction({ kind, name, pathScope: abs ? "inside" : "outside", target: rel });
  }
  return normalizeAction({ kind, name, pathScope: "none", target: String(tool.title || name) });
}

export function buildFsWriteAction(rel: string): PolicyAction {
  return normalizeAction({ kind: "edit", name: "write_file", pathScope: "inside", target: rel });
}

/** Files known for this turn that a batch reversible grant would cover (current tool + edits so far). */
export function reversibleFilesForTurn(rt: Runtime, projectPath: string, extraPath?: string | null): string[] {
  const out: string[] = [];
  const add = (value: string | null | undefined) => {
    const clean = normalizePolicyField(value).slice(0, 240);
    if (clean && !out.includes(clean) && out.length < 20) out.push(clean);
  };
  for (const [, tool] of rt.tools) {
    if (!tool || tool.status === "completed" || tool.status === "failed") continue;
    const action = buildToolAction(projectPath, tool);
    if (runtimeDoorVerdict(action, classifyDoorTS(action), projectPath, rt.turn).doorClass !== "reversible") continue;
    if (action.pathScope === "inside") {
      const rel = toolPaths(tool.rawInput);
      if (rel) add(normalizedToolPath(rel, projectPath));
      continue;
    }
    const write = parseShellWrite(action.target);
    if (write) {
      for (const target of write.targets) add(normalizedToolPath(target, projectPath));
    }
  }
  for (const e of rt.turn?.edits || []) add(e.path);
  if (extraPath) add(extraPath);
  return out;
}

export type GrantCovers = {
  edits: boolean;
  checks: boolean;
  shellWrites: boolean;
  checkCommands?: string[];
};

/** What a reversible grant card covers in this turn: edit turns keep the full edit grant wording, check-only turns name the check commands. */
export function grantCoversForTurn(
  rt: Runtime,
  waiter: PermissionWaiter,
  tool: ToolState | null,
): GrantCovers {
  const turn = rt.turn;
  const pending = [...rt.tools.values()].filter((t) => t && t.status !== "completed" && t.status !== "failed");
  const currentCheck = Boolean(tool && isCheckTool(tool));
  const currentEdit =
    Boolean(waiter.fsWrite) ||
    Boolean(tool && isMutationTool(tool)) ||
    waiter.doorReason === SHELL_WRITE_REASON;
  const edits =
    currentEdit ||
    pending.some((t) => isMutationTool(t)) ||
    (turn?.edits.length || 0) > 0;
  const hasCheck =
    currentCheck ||
    pending.some((t) => isCheckTool(t)) ||
    (turn?.checks.length || 0) > 0;
  if (edits || !hasCheck) return { edits: true, checks: true, shellWrites: true };
  const commands: string[] = [];
  const add = (value: string | null | undefined) => {
    const clean = normalizePolicyField(value).slice(0, 200);
    if (clean && !commands.includes(clean) && commands.length < 5) commands.push(clean);
  };
  if (currentCheck) {
    add(tool ? toolCommand(tool.rawInput) : "");
    add(waiter.action?.target);
    if (!commands.length && tool) add(tool.title || tool.name);
  }
  for (const t of pending) if (isCheckTool(t)) add(toolCommand(t.rawInput));
  for (const c of turn?.checks || []) add(c.command);
  return {
    edits: false,
    checks: true,
    shellWrites: false,
    ...(commands.length ? { checkCommands: commands } : {}),
  };
}
