import path from "node:path";
import { toolCommand } from "./diff.ts";
import type { DoorClass, PermissionOption, PolicyAction, PromptImage, ToolState } from "./types.ts";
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
  action?: PolicyAction;
  doorClass?: DoorClass;
  doorReason?: string;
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

/** Validate the raw options from session/request_permission before any waiter is registered. */
export function validatePermissionOptions(raw: unknown): PermissionOption[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new Error("options must be a non-empty array");
  if (raw.length > 64) throw new Error("too many options (max 64)");
  const seen = new Set<string>();
  const fieldOk = (value: string) => value.length <= 512 && !/[\t\n\r\0]/.test(value);
  const out: PermissionOption[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new Error("each option must be an object");
    const rec = item as Record<string, unknown>;
    if (typeof rec.optionId !== "string" || !rec.optionId.trim()) throw new Error("optionId must be a non-empty string");
    if (!fieldOk(rec.optionId)) throw new Error("optionId is invalid");
    if (seen.has(rec.optionId)) throw new Error("duplicate optionId: " + rec.optionId);
    if (rec.kind !== undefined && (typeof rec.kind !== "string" || !fieldOk(rec.kind))) throw new Error("kind must be a string");
    if (rec.name !== undefined && (typeof rec.name !== "string" || !fieldOk(rec.name))) throw new Error("name must be a string");
    seen.add(rec.optionId);
    out.push({ ...(rec as PermissionOption) });
  }
  return out;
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

const ACP_TOOL_KINDS = new Set(["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "switch_mode", "other"]);

/** Validate an ACP tool kind and keep only its first safe token. Unknown or malformed kinds become "other". */
export function sanitizeToolKind(raw: unknown): string {
  if (typeof raw !== "string") return "other";
  const first = raw.slice(0, 256).trim().split(/\s+/)[0] || "";
  const token = (first.match(/^[A-Za-z0-9_]+/) || [""])[0];
  return ACP_TOOL_KINDS.has(token) ? token : "other";
}

/** Keep a tool name as one safe token: no whitespace, controls or injection characters. */
export function sanitizeToolName(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const first = raw.slice(0, 512).trim().split(/\s+/)[0] || "";
  const token = (first.match(/^[A-Za-z0-9_.:/-]+/) || [""])[0];
  return token.slice(0, 120);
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

import { isCheckCommand } from "./shell.ts";
export { isCheckCommand, isMutatingCommand } from "./shell.ts";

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
