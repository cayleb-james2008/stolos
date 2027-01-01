// Tool cards. A stretch of work is every tool call between two things worth reading in the chat.
import type { RunState } from "./run-state.ts";
import type { FleetEvent, ToolState } from "./types.ts";
import { pathOf } from "./tool-text.ts";

/** Helpers and the plan have their own places on screen. */
function hidden(tool: ToolState): boolean {
  return tool.name === "subagent" || /(^|[_.:])plan$/.test(tool.name || "");
}

function noteSkill(s: RunState, tool: ToolState): void {
  const fromPath = /skills\/([^/]+)\/SKILL\.md$/.exec(pathOf(tool))?.[1];
  const input = tool.rawInput as { name?: unknown; skill?: unknown } | undefined;
  const fromTool = tool.name === "skill" ? String(input?.name ?? input?.skill ?? "") : "";
  const name = fromPath || fromTool;
  if (name && !s.skills.includes(name)) s.skills = [...s.skills, name];
}

export function applyTool(s: RunState, ev: FleetEvent, tool: ToolState | undefined): void {
  if (!tool?.toolCallId) return;
  const id = tool.toolCallId;
  const at = s.toolAt[id];
  if (tool.refused === "no") s.noes = [...s.noes, ev.at];
  if (at !== undefined) {
    const item = s.items[at];
    if (item?.kind !== "work") return;
    const steps = item.steps.map((t) => (t.toolCallId === id ? { ...t, ...tool } : t));
    s.items[at] = { ...item, steps, endedAt: ev.at };
    noteSkill(s, { ...tool });
    return;
  }
  if (hidden(tool)) return;
  noteSkill(s, tool);
  const last = s.items[s.items.length - 1];
  if (last?.kind === "work" && last.turnId === s.turnId) {
    s.items[s.items.length - 1] = { ...last, steps: [...last.steps, tool], endedAt: ev.at };
    s.toolAt[id] = s.items.length - 1;
  } else {
    s.toolAt[id] = s.items.length;
    s.items.push({ kind: "work", id: "w" + id, steps: [tool], startedAt: ev.at, endedAt: ev.at, turnId: s.turnId });
  }
}
