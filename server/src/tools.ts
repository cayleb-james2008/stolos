import path from "node:path";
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
  return tool.status === "completed";
}
