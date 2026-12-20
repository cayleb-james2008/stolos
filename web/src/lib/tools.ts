import type { ToolState } from "./types";
import { TOOL_COMMAND_KEYS, TOOL_PATH_KEYS, firstStringField, joinStringArray } from "../../../shared/tool-input";

export function toolPathOf(rawInput: unknown): string {
  if (!rawInput || typeof rawInput !== "object") return "";
  const r = rawInput as Record<string, unknown>;
  return firstStringField(r, TOOL_PATH_KEYS, false) ?? "";
}

export function toolCwdOf(rawInput: unknown): string {
  if (!rawInput || typeof rawInput !== "object") return "";
  const r = rawInput as Record<string, unknown>;
  for (const k of ["cwd", "workdir", "workingDirectory", "directory"]) {
    if (typeof r[k] === "string") return r[k] as string;
  }
  return "";
}

export function toolCommandOf(rawInput: unknown): string {
  if (!rawInput || typeof rawInput !== "object") return "";
  const r = rawInput as Record<string, unknown>;
  return firstStringField(r, TOOL_COMMAND_KEYS, false) ?? joinStringArray(r.command, " ") ?? "";
}

export function toolOutputText(tool: ToolState | null | undefined): string {
  if (!tool) return "";
  const parts: string[] = [];
  const ro = tool.rawOutput;
  if (typeof ro === "string") parts.push(ro);
  else if (ro && typeof ro === "object") {
    const r = ro as Record<string, unknown>;
    for (const k of ["stdout", "stderr", "output", "text", "result"]) {
      if (typeof r[k] === "string") parts.push(r[k] as string);
    }
    if (!parts.length) {
      try {
        parts.push(JSON.stringify(ro));
      } catch {
        // ignore
      }
    }
  }
  if (Array.isArray(tool.content)) {
    for (const c of tool.content) {
      const rec = c as Record<string, any> | null;
      if (rec && rec.type === "content" && rec.content && typeof rec.content.text === "string") parts.push(rec.content.text);
      else if (rec && rec.type === "text" && typeof rec.text === "string") parts.push(rec.text);
    }
  }
  return parts.join("\n").trim();
}

export function toolInputText(tool: ToolState): string {
  if (tool.rawInput === undefined) return "";
  try {
    return JSON.stringify(tool.rawInput, null, 2);
  } catch {
    return String(tool.rawInput);
  }
}

export function toolSubtitle(tool: ToolState): string {
  const cmd = toolCommandOf(tool.rawInput);
  if (cmd) return "$ " + cmd;
  const p = toolPathOf(tool.rawInput);
  if (p) return p;
  return "";
}
