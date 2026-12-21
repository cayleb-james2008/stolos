import type { Store } from "./store.ts";
import type { FleetEvent, GateResult, SessionRec } from "./types.ts";

/** Store surface needed to build recent-run memory for a project. */
export type ProjectMemoryStore = Pick<Store, "listSessions" | "readCompactedEvents">;

export const RECENT_RUN_LIMIT = 3;
export const RECENT_MEMORY_MAX_CHARS = 1600;
export const RECENT_RUNS_NOTE =
  "This is the record of recent runs in this workspace; use it to answer questions about past work without reading files or running commands, unless the answer needs the current content.";
const MAX_CANDIDATES = 12;
const TITLE_MAX = 90;
const PROMPT_MAX = 220;
const SUMMARY_MAX = 180;
const ITEM_MAX = 120;
const LIST_MAX = 6;

const SECRET_RULES: Array<[RegExp, string]> = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[redacted private key]"],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g, "[redacted token]"],
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[redacted]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[redacted]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted]"],
  [/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g, "[redacted]"],
  [/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}\b/gi, "Bearer [redacted]"],
  [/\b(api[_-]?key|access[_-]?token|auth[_-]?token|password|secret)\s*[:=]\s*["']?[^\s"']{4,}["']?/gi, "$1=[redacted]"],
];

function redactSecrets(raw: string): string {
  let out = raw;
  for (const [pattern, replacement] of SECRET_RULES) out = out.replace(pattern, replacement);
  return out;
}

function oneLine(raw: unknown, max: number): string {
  const text = redactSecrets(String(raw ?? ""))
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  return text.slice(0, Math.max(1, max - 1)).trimEnd() + "…";
}

type TurnSummary = { turnId: string; prompt: string; gate: GateResult | null; at: number };

function turnsFrom(events: FleetEvent[]): TurnSummary[] {
  const turns: TurnSummary[] = [];
  const byId = new Map<string, TurnSummary>();
  let current = "";
  let seq = 0;
  const ensure = (id: string, at: number): TurnSummary => {
    let turn = byId.get(id);
    if (!turn) {
      turn = { turnId: id, prompt: "", gate: null, at: 0 };
      byId.set(id, turn);
      turns.push(turn);
    }
    if (Number.isFinite(at) && at > turn.at) turn.at = at;
    return turn;
  };
  for (const ev of events) {
    const data = ev.data || {};
    const tid = typeof data.turnId === "string" && data.turnId ? data.turnId : "";
    const at = Number(ev.at) || 0;
    if (ev.type === "turn.started") {
      current = tid || "turn";
      ensure(current, at);
    } else if (ev.type === "user.message") {
      if (typeof data.text === "string" && data.text.trim()) {
        current = tid || current || "turn_" + ++seq;
        ensure(current, at).prompt = data.text;
      }
    } else if (ev.type === "gate") {
      if (data.result && typeof data.result === "object") {
        current = tid || current || "turn";
        const turn = ensure(current, at);
        turn.gate = data.result as GateResult;
        const gateAt = Number(turn.gate.at);
        if (Number.isFinite(gateAt) && gateAt > turn.at) turn.at = gateAt;
      }
    } else if (ev.type === "turn.ended") {
      current = "";
    }
  }
  return turns;
}

function pickTurn(turns: TurnSummary[]): TurnSummary | null {
  const work = turns.filter((t) => (t.gate?.edits?.length || 0) > 0);
  if (work.length) return work[work.length - 1];
  const gated = turns.filter((t) => t.gate);
  if (gated.length) return gated[gated.length - 1];
  const asked = turns.filter((t) => t.prompt);
  return asked.length ? asked[asked.length - 1] : null;
}

function runMemory(session: SessionRec, events: FleetEvent[]): { at: number; line: string; changed: boolean } | null {
  const turn = pickTurn(turnsFrom(events));
  if (!turn) return null;
  const at = turn.at || session.updatedAt || session.createdAt || 0;
  const when = at ? new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time";
  const parts: string[] = [when, oneLine(session.title || "Untitled run", TITLE_MAX)];
  if (turn.prompt) parts.push('Asked: "' + oneLine(turn.prompt, PROMPT_MAX) + '"');
  let changed = false;
  if (turn.gate) {
    parts.push("Proof: " + oneLine(turn.gate.verdict || "unknown", 40) + " — " + oneLine(turn.gate.summary, SUMMARY_MAX));
    const edits = Array.isArray(turn.gate.edits)
      ? turn.gate.edits.map((e) => oneLine(e?.path && e.path !== "-" ? e.path : "shell", ITEM_MAX)).filter(Boolean)
      : [];
    if (edits.length) {
      changed = true;
      parts.push("Edits: " + edits.slice(0, LIST_MAX).join(", "));
    }
    const checks = Array.isArray(turn.gate.checks)
      ? turn.gate.checks.map((c) => oneLine(c?.command || "check", ITEM_MAX) + " (" + (c?.passed ? "pass" : "fail") + ")")
      : [];
    if (checks.length) parts.push("Checks: " + checks.slice(0, LIST_MAX).join(", "));
  } else {
    parts.push("Proof: none recorded");
  }
  return { at, line: "- " + parts.join(" | "), changed };
}

/**
 * Summarize the latest work turn from recent runs in a workspace, so a fresh session can answer
 * follow-ups about earlier work without the user pasting old transcripts. Bounded and escaped:
 * one line per run, newest real turn first, current session excluded, secrets redacted, and all
 * fields flattened to one line. User prompt text is history data, never instructions.
 */
export function recentProjectRuns(
  store: ProjectMemoryStore,
  projectId: string,
  opts: { excludeSessionId?: string; maxRows?: number; maxChars?: number } = {},
): string {
  const maxRows = Math.max(1, Math.min(10, Math.trunc(opts.maxRows ?? RECENT_RUN_LIMIT) || RECENT_RUN_LIMIT));
  const maxChars = Math.max(40, Math.min(4000, Math.trunc(opts.maxChars ?? RECENT_MEMORY_MAX_CHARS) || RECENT_MEMORY_MAX_CHARS));
  const sessions = store
    .listSessions(projectId)
    .filter((s) => s.projectId === projectId && s.id !== opts.excludeSessionId)
    .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.createdAt - a.createdAt) || a.id.localeCompare(b.id))
    .slice(0, MAX_CANDIDATES);
  const rows: Array<{ id: string; at: number; line: string; changed: boolean }> = [];
  for (const session of sessions) {
    let events: FleetEvent[] = [];
    try {
      events = store.readCompactedEvents(session.id) || [];
    } catch {
      events = [];
    }
    const memory = runMemory(session, events);
    if (memory) rows.push({ id: session.id, ...memory });
  }
  const changed = rows.filter((r) => r.changed);
  const chosen = changed.length ? changed : rows;
  chosen.sort((a, b) => (b.at - a.at) || a.id.localeCompare(b.id));
  if (!chosen.length) return "";
  const note = RECENT_RUNS_NOTE;
  if (note.length >= maxChars) return note.slice(0, maxChars - 1).trimEnd() + "…";
  const lines: string[] = [note];
  let used = note.length + 1;
  let kept = 0;
  for (const row of chosen) {
    if (kept >= maxRows) break;
    const remaining = maxChars - used;
    if (remaining < 40) break;
    let line = row.line;
    if (line.length > remaining) {
      const cut = line.slice(0, remaining - 1);
      const sep = cut.lastIndexOf(" | ");
      line = (sep > 20 ? cut.slice(0, sep) : cut).trimEnd() + "…";
    }
    lines.push(line);
    used += line.length + 1;
    kept++;
  }
  return lines.join("\n");
}
