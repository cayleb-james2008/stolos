import type { FleetEvent, ToolState } from "./types.ts";

/** A tool step is open until the engine reports completed or failed (a missing status is pending). */
export function isOpenToolStatus(status: unknown): boolean {
  return status === undefined || status === "pending" || status === "in_progress";
}

/** Turn an abandoned tool step into an honest failed card, keeping its inputs and prior output. */
export function failOpenTool(tool: ToolState, reason: string): ToolState {
  const existing = Array.isArray(tool.content) ? tool.content : [];
  const content = [...existing, { type: "content", content: { type: "text", text: reason } }];
  return { ...tool, status: "failed", content };
}

/** Latest tool states still open from a persisted session log (used by restart recovery). */
export function openToolsFromEvents(events: FleetEvent[]): ToolState[] {
  const latest = new Map<string, ToolState>();
  for (const ev of events) {
    if (ev.type !== "tool.call" && ev.type !== "tool.update") continue;
    const tool = ev.data?.tool as ToolState | undefined;
    if (!tool || typeof tool !== "object" || typeof tool.toolCallId !== "string" || !tool.toolCallId) continue;
    latest.set(tool.toolCallId, tool);
  }
  return [...latest.values()].filter((tool) => isOpenToolStatus(tool.status));
}
