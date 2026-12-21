import type { Store } from "./store.ts";
import type { FleetEvent, GateResult, SessionRec } from "./types.ts";

/** Store surface needed to build recent-run memory for a project. */
export type ProjectMemoryStore = Pick<Store, "listSessions" | "readCompactedEvents">;

export const RECENT_RUN_LIMIT = 3;
export const RECENT_MEMORY_MAX_CHARS = 1600;
const TITLE_MAX = 90;
const PROMPT_MAX = 220;
const SUMMARY_MAX = 180;
const ITEM_MAX = 120;
const LIST_MAX = 6;

function oneLine(raw: unknown, max: number): string {
  const text = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(1, max - 1)).trimEnd() + "…";
}

function runLine(session: SessionRec, events: FleetEvent[]): string | null {
  let prompt = "";
  let gate: GateResult | null = null;
  for (const ev of events) {
    const data = ev.data || {};
    if (ev.type === "user.message" && typeof data.text === "string" && data.text.trim()) prompt = data.text;
    if (ev.type === "gate" && data.result && typeof data.result === "object") gate = data.result as GateResult;
  }
  if (!prompt && !gate) return null;
  const at = session.updatedAt || session.createdAt || 0;
  const when = at ? new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time";
  const parts: string[] = [when, oneLine(session.title || "Untitled run", TITLE_MAX)];
  if (prompt) parts.push('Asked: "' + oneLine(prompt, PROMPT_MAX) + '"');
  if (gate) {
    parts.push("Proof: " + oneLine(gate.verdict || "unknown", 40) + " — " + oneLine(gate.summary, SUMMARY_MAX));
    const edits = Array.isArray(gate.edits)
      ? gate.edits.map((e) => oneLine(e?.path || "shell", ITEM_MAX)).filter(Boolean)
      : [];
    if (edits.length) parts.push("Edits: " + edits.slice(0, LIST_MAX).join(", "));
    const checks = Array.isArray(gate.checks)
      ? gate.checks.map((c) => oneLine(c?.command || "check", ITEM_MAX) + " (" + (c?.passed ? "pass" : "fail") + ")")
      : [];
    if (checks.length) parts.push("Checks: " + checks.slice(0, LIST_MAX).join(", "));
  } else {
    parts.push("Proof: none recorded");
  }
  return "- " + parts.join(" | ");
}

/**
 * Summarize the latest turns from recent runs in a workspace, so a fresh session can answer
 * follow-ups about earlier work without the user pasting old transcripts. Bounded and escaped:
 * one line per run, newest first, current session excluded, and all fields flattened to one line.
 */
export function recentProjectRuns(
  store: ProjectMemoryStore,
  projectId: string,
  opts: { excludeSessionId?: string; maxRows?: number; maxChars?: number } = {},
): string {
  const maxRows = Math.max(1, Math.min(10, Math.trunc(opts.maxRows ?? RECENT_RUN_LIMIT) || RECENT_RUN_LIMIT));
  const maxChars = Math.max(80, Math.min(4000, Math.trunc(opts.maxChars ?? RECENT_MEMORY_MAX_CHARS) || RECENT_MEMORY_MAX_CHARS));
  const sessions = store
    .listSessions(projectId)
    .filter((s) => s.projectId === projectId && s.id !== opts.excludeSessionId)
    .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt) || a.id.localeCompare(b.id));
  const lines: string[] = [];
  let used = 0;
  for (const session of sessions) {
    if (lines.length >= maxRows) break;
    let events: FleetEvent[] = [];
    try {
      events = store.readCompactedEvents(session.id) || [];
    } catch {
      events = [];
    }
    const line = runLine(session, events);
    if (!line) continue;
    const remaining = maxChars - used;
    if (remaining < 40) break;
    const clipped = line.length > remaining ? line.slice(0, remaining - 1).trimEnd() + "…" : line;
    lines.push(clipped);
    used += clipped.length + 1;
  }
  return lines.join("\n");
}
