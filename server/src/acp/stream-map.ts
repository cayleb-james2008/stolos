// Normalization helpers for ACP v1 config options, effort suffixes, MCP capabilities and session updates.
import { EFFORTS } from "../model-catalog.ts";
import type { ConfigOption, EngineKind } from "../types.ts";

const EFFORT_SUFFIX = /^(.+)\[(none|minimal|low|medium|high|xhigh|max|auto|default)\]$/i;

/** Split codex-acp style "gpt-6-luna[high]" into base model id + normalized effort. */
export function parseEffortSuffix(rawId: string): { model: string; effort?: string } {
  const m = EFFORT_SUFFIX.exec(rawId.trim());
  if (!m) return { model: rawId.trim() };
  return { model: m[1]!, effort: m[2]!.toLowerCase() };
}

/** Recombine a base model id and effort for codex-acp's bracketed model identifiers. */
export function formatBracketedModel(model: string, effort?: string): string {
  const clean = parseEffortSuffix(model).model;
  if (!effort || effort === "default" || effort === "auto") return clean;
  return `${clean}[${effort.toLowerCase()}]`;
}

/** True when the ACP agent explicitly supports HTTP MCP servers in session/new. */
export function supportsHttpMcp(agentCapabilities: any): boolean {
  if (!agentCapabilities || typeof agentCapabilities !== "object") return true;
  const mcp = agentCapabilities.mcpCapabilities;
  if (!mcp || typeof mcp !== "object") return true;
  return mcp.http !== false;
}

/** True when the ACP agent advertises steering / prompt queueing mid-turn. */
export function supportsSteering(agentCapabilities: any): boolean {
  const meta = agentCapabilities?._meta;
  return Boolean(meta?.fx?.steering || meta?.claudeCode?.promptQueueing);
}

/** True when the ACP agent accepts systemPrompt directly in session/new. */
export function supportsSessionSystemPrompt(agentCapabilities: any): boolean {
  return Boolean(agentCapabilities?.sessionCapabilities?.systemPrompt);
}

/** True when the ACP agent supports session/fork. */
export function supportsSessionFork(agentCapabilities: any): boolean {
  return Boolean(agentCapabilities?.sessionCapabilities?.fork);
}

function normalizeRawOption(raw: any): ConfigOption | null {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string") return null;
  const options = Array.isArray(raw.options)
    ? raw.options
        .map((o: any) => {
          if (typeof o === "string") return { value: o, name: o };
          if (!o || typeof o !== "object") return null;
          const value = String(o.value ?? o.id ?? o.name ?? "");
          if (!value) return null;
          return {
            value,
            name: String(o.name ?? value),
            ...(o.description ? { description: String(o.description) } : {}),
            ...(o.meta !== undefined ? { meta: o.meta } : {}),
          };
        })
        .filter(Boolean) as NonNullable<ConfigOption["options"]>
    : undefined;
  return {
    id: raw.id,
    name: String(raw.name ?? raw.id),
    ...(raw.category ? { category: String(raw.category) } : {}),
    ...(raw.description ? { description: String(raw.description) } : {}),
    type: String(raw.type ?? "select"),
    ...(raw.currentValue !== undefined ? { currentValue: String(raw.currentValue) } : {}),
    ...(options ? { options } : {}),
  };
}

/**
 * Normalize ACP `session/new` configOptions + optional `models.availableModels` (codex-acp)
 * into a uniform Stolos `ConfigOption[]` list with an explicit `effort` selector when bracketed efforts exist.
 */
export function normalizeConfigOptions(rawOptions: unknown, rawModels?: unknown): ConfigOption[] {
  const out: ConfigOption[] = [];
  if (Array.isArray(rawOptions)) {
    for (const item of rawOptions) {
      const norm = normalizeRawOption(item);
      if (norm) out.push(norm);
    }
  }
  const hasEffort = out.some((o) => o.id === "effort");
  const modelList = Array.isArray((rawModels as any)?.availableModels)
    ? (rawModels as any).availableModels
    : Array.isArray(rawModels)
      ? rawModels
      : [];

  if (!hasEffort && modelList.length > 0) {
    const foundEfforts = new Set<string>();
    const currentRaw = String((rawModels as any)?.currentModelId ?? out.find((o) => o.id === "model")?.currentValue ?? "");
    const currentParsed = parseEffortSuffix(currentRaw);
    for (const entry of modelList) {
      const id = typeof entry === "string" ? entry : String(entry?.modelId ?? entry?.id ?? "");
      const parsed = parseEffortSuffix(id);
      if (parsed.effort && (!currentParsed.model || parsed.model === currentParsed.model)) {
        foundEfforts.add(parsed.effort);
      }
    }
    if (foundEfforts.size > 0) {
      const ordered = [...EFFORTS.filter((e) => foundEfforts.has(e)), ...[...foundEfforts].filter((e) => !EFFORTS.includes(e))];
      out.push({
        id: "effort",
        name: "Effort",
        type: "select",
        currentValue: currentParsed.effort ?? ordered[0],
        options: ordered.map((value) => ({ value, name: value[0]!.toUpperCase() + value.slice(1) })),
      });
    }
  }
  return out;
}

/** Translate adapter-specific ACP session/update notifications into Stolos's canonical shape. */
export function normalizeUpdate(engine: EngineKind, update: any): any {
  if (!update || typeof update !== "object") return update;
  if (engine === "opencode" && update.sessionUpdate === "child_session_update") {
    return {
      sessionUpdate: "helper_update",
      helper: String(update.agent ?? update.childSessionId ?? "helper"),
      update: update.update,
    };
  }
  if (update.sessionUpdate === "config_option_update" && Array.isArray(update.configOptions)) {
    return { ...update, configOptions: normalizeConfigOptions(update.configOptions) };
  }
  return update;
}
