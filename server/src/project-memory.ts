import type { Store } from "./store.ts";
import type { FleetEvent, SessionRec } from "./types.ts";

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

export function redactSecrets(raw: string): string {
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

/** How a turn ended, from a "result" event or an older "gate" event. */
type Proof = { word: string; line: string; edits: string[]; checks: string[] };
type TurnSummary = { turnId: string; prompt: string; proof: Proof | null; edits: string[]; checks: string[]; at: number };

function oldProof(result: any): Proof {
  return {
    word: String(result.verdict || "unknown"),
    line: String(result.summary ?? ""),
    edits: (Array.isArray(result.edits) ? result.edits : []).map((e: any) => (e?.path && e.path !== "-" ? e.path : "shell")),
    checks: (Array.isArray(result.checks) ? result.checks : []).map((c: any) => (c?.command || "check") + " (" + (c?.passed ? "pass" : "fail") + ")"),
  };
}

function turnsFrom(events: FleetEvent[]): TurnSummary[] {
  const turns: TurnSummary[] = [];
  const byId = new Map<string, TurnSummary>();
  let current = "";
  let seq = 0;
  const ensure = (id: string, at: number): TurnSummary => {
    let turn = byId.get(id);
    if (!turn) {
      turn = { turnId: id, prompt: "", proof: null, edits: [], checks: [], at: 0 };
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
        turn.proof = oldProof(data.result);
        const gateAt = Number((data.result as { at?: unknown }).at);
        if (Number.isFinite(gateAt) && gateAt > turn.at) turn.at = gateAt;
      }
    } else if (ev.type === "changes" && tid) {
      ensure(tid, at).edits = (Array.isArray(data.files) ? data.files : []).map((f: any) => String(f?.path ?? ""));
    } else if (ev.type === "check" && tid && data.state !== "running" && (data.when ?? "after") === "after") {
      ensure(tid, at).checks.push(String(data.command) + " (" + (data.state === "passed" ? "pass" : "fail") + ")");
    } else if (ev.type === "result" && tid) {
      const turn = ensure(tid, at);
      turn.proof = { word: String(data.word), line: String(data.line ?? ""), edits: turn.edits, checks: turn.checks };
    } else if (ev.type === "turn.ended") {
      current = "";
    }
  }
  return turns;
}

function pickTurn(turns: TurnSummary[]): TurnSummary | null {
  return (
    turns.findLast((t) => t.proof?.edits.length) ?? turns.findLast((t) => t.proof) ?? turns.findLast((t) => t.prompt) ?? null
  );
}

function runMemory(session: SessionRec, events: FleetEvent[]): { at: number; line: string; changed: boolean } | null {
  const turn = pickTurn(turnsFrom(events));
  if (!turn) return null;
  const at = turn.at || session.updatedAt || session.createdAt || 0;
  const when = at ? new Date(at).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "unknown time";
  const parts: string[] = [when, oneLine(session.title || "Untitled run", TITLE_MAX)];
  if (turn.prompt) parts.push('Asked: "' + oneLine(turn.prompt, PROMPT_MAX) + '"');
  let changed = false;
  if (turn.proof) {
    parts.push("Proof: " + oneLine(turn.proof.word, 40) + " — " + oneLine(turn.proof.line, SUMMARY_MAX));
    const edits = turn.proof.edits.map((e) => oneLine(e, ITEM_MAX)).filter(Boolean);
    if (edits.length) {
      changed = true;
      parts.push("Edits: " + edits.slice(0, LIST_MAX).join(", "));
    }
    const checks = turn.proof.checks.map((c) => oneLine(c, ITEM_MAX));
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
