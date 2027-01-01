import type { Store } from "./store.ts";
import type { FleetEvent, SessionRec } from "./types.ts";
import { flattenSearchText, searcher, type Found } from "../../shared/search-text.ts";
import { once } from "./run/heard.ts";

export type RunSearchResult = {
  sessionId: string;
  projectId: string;
  sessionTitle: string;
  seq: number;
  kind: string;
  snippet: string;
  at: number;
  /** The message it stands in, in a chat of OpenCode. */
  message?: string;
  /** His words are all there, but not as he typed them. */
  apart?: true;
};

/** Else in the order they have. */
export const wordForWord = (results: RunSearchResult[]): RunSearchResult[] => [...results.filter((r) => !r.apart), ...results.filter((r) => r.apart)];

export type RunSearchResponse = {
  query: string;
  results: RunSearchResult[];
  truncated: boolean;
  sessionsScanned: number;
  eventsScanned: number;
};

export const MAX_RUN_SEARCH_QUERY = 200;
export const MAX_RUN_SEARCH_LIMIT = 100;
export const DEFAULT_RUN_SEARCH_LIMIT = 60;
export const DEFAULT_RUN_SEARCH_PER_SESSION = 8;
export const DEFAULT_MAX_EVENTS_PER_SESSION = 5000;
export const DEFAULT_MAX_SESSIONS = 100;
export const DEFAULT_MAX_TOTAL_EVENTS = 20_000;
const MAX_TEXT_PER_EVENT = 24_000;

type Clip = { clipped: boolean };

function hasContent(value: unknown): boolean {
  if (typeof value === "string") return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === "object") return Object.keys(value as object).length > 0;
  return typeof value === "number" || typeof value === "boolean";
}

export type RunSearchStore = Pick<Store, "listSessions" | "readEvents">;

export function parseRunSearchQuery(raw: unknown): { ok: true; query: string } | { ok: false; error: string } {
  if (raw !== null && raw !== undefined && typeof raw !== "string") return { ok: false, error: "Bad search query" };
  const query = String(raw ?? "").trim();
  if (query.length > MAX_RUN_SEARCH_QUERY) return { ok: false, error: "Search query is too long" };
  return { ok: true, query };
}

function snippetFor(text: string, search: (flat: string) => Found | null, clip: Clip): Found | null {
  if (text.length > MAX_TEXT_PER_EVENT) clip.clipped = true;
  const clipped = text.length > MAX_TEXT_PER_EVENT ? text.slice(0, MAX_TEXT_PER_EVENT) : text;
  return search(flattenSearchText(clipped));
}

const SKIP_KEYS = new Set(["data", "images", "beforeBase64", "base64", "dataUrl"]);

function collectText(value: unknown, out: string[], depth: number, budget: { used: number }, clip: Clip): void {
  if (budget.used >= MAX_TEXT_PER_EVENT) {
    if (hasContent(value)) clip.clipped = true;
    return;
  }
  if (depth > 6) {
    if (hasContent(value)) clip.clipped = true;
    return;
  }
  if (typeof value === "string") {
    const s = value.trim();
    if (!s) return;
    const take = Math.min(s.length, MAX_TEXT_PER_EVENT - budget.used);
    if (take < s.length) clip.clipped = true;
    out.push(s.slice(0, take));
    budget.used += take + 1;
    return;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    const s = String(value);
    if (budget.used + s.length <= MAX_TEXT_PER_EVENT) {
      out.push(s);
      budget.used += s.length + 1;
    } else {
      clip.clipped = true;
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > 80) clip.clipped = true;
    for (const item of value.slice(0, 80)) collectText(item, out, depth + 1, budget, clip);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (SKIP_KEYS.has(key) || /base64|data[-_]?url/i.test(key)) continue;
      collectText(entry, out, depth + 1, budget, clip);
    }
  }
}

function toolText(tool: unknown, clip: Clip): string {
  if (!tool || typeof tool !== "object") return "";
  const t = tool as Record<string, unknown>;
  const parts: string[] = [];
  for (const key of ["title", "name", "kind"]) {
    if (typeof t[key] === "string" && String(t[key]).trim()) parts.push(String(t[key]).trim());
  }
  const budget = { used: parts.join(" ").length };
  for (const field of [t.rawInput, t.rawOutput, t.content]) collectText(field, parts, 0, budget, clip);
  return parts.join(" ");
}

type EventText = { kind: string; text: string; display?: string };

/** Plain-prose proof text for display: never the raw receipt lines or tokens. */
function proofDisplayText(result: Record<string, unknown>): string {
  const parts: string[] = [];
  if (typeof result.verdict === "string" && result.verdict) parts.push(result.verdict + ".");
  if (typeof result.summary === "string" && result.summary) parts.push(result.summary);
  const edits = Array.isArray(result.edits) ? result.edits : [];
  const checks = Array.isArray(result.checks) ? result.checks : [];
  if (!edits.length && !checks.length && typeof result.receiptText === "string") {
    // Older stored gate events may only carry the raw v1 receipt; recover plain words from it.
    for (const line of result.receiptText.split("\n")) {
      const t = line.trim();
      const edit = /^edit\s+\d+\s+(\S+)\s+(\S+)$/.exec(t);
      if (edit) {
        const p = edit[1] === "-" ? "" : edit[1].replace(/_/g, " ");
        const kind = edit[2] === "-" ? "" : edit[2];
        parts.push(p ? "Edited " + p + (kind ? " (" + kind + ")" : "") : "Edited a file");
        continue;
      }
      const check = /^check\s+\d+\s+(pass|fail)\s+(\S+)\s+(.+)$/.exec(t);
      if (check) {
        const outcome = check[1] === "pass" ? "passed" : "failed";
        const exit = check[2] === "-" ? "" : " (exit " + check[2] + ")";
        parts.push("Checked " + check[3] + " " + outcome + exit);
      }
    }
  }
  for (const entry of edits) {
    if (!entry || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    const p = typeof r.path === "string" && r.path ? r.path : "";
    const kind = typeof r.kind === "string" && r.kind ? r.kind : "";
    parts.push(p ? "Edited " + p + (kind ? " (" + kind + ")" : "") : "Edited a file");
  }
  for (const entry of checks) {
    if (!entry || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    const command = typeof r.command === "string" ? r.command : "";
    if (!command) continue;
    const exit = typeof r.exitCode === "number" ? " (exit " + r.exitCode + ")" : "";
    parts.push("Checked " + command + (r.passed === true ? " passed" : " failed") + exit);
  }
  const contract = result.done_contract && typeof result.done_contract === "object" ? (result.done_contract as Record<string, unknown>) : null;
  if (contract) {
    if (typeof contract.request === "string" && contract.request) parts.push("Done contract for: " + contract.request);
    const criteria = Array.isArray(contract.criteria) ? contract.criteria : [];
    for (const entry of criteria) {
      if (!entry || typeof entry !== "object") continue;
      const c = entry as Record<string, unknown>;
      if (typeof c.criterion === "string" && c.criterion) parts.push("Criterion: " + c.criterion);
    }
  }
  return parts.join(" ");
}

function eventTexts(ev: FleetEvent, clip: Clip): EventText[] {
  const d = ev.data || {};
  switch (ev.type) {
    case "user.message":
      return typeof d.text === "string" ? [{ kind: "You", text: d.text }] : [];
    case "message.delta": {
      const role = String(d.role || "");
      if (role === "agent") return [{ kind: "Fleet", text: String(d.text ?? "") }];
      if (role === "thought") return [{ kind: "Thought", text: String(d.text ?? "") }];
      return [];
    }
    case "result":
      return typeof d.line === "string" ? [{ kind: "Proof", text: String(d.word ?? "") + " " + d.line, display: d.line }] : [];
    case "turn.steered":
      return typeof d.text === "string" ? [{ kind: "Steer", text: d.text }] : [];
    case "notice":
      return typeof d.text === "string" ? [{ kind: "Notice", text: d.text }] : [];
    case "session.error":
      return [{ kind: "Notice", text: String(d.message ?? "") }];
    case "plan": {
      const entries = Array.isArray(d.steps) ? d.steps : Array.isArray(d.entries) ? d.entries : [];
      const text = entries.map((entry: any) => String(entry?.text ?? entry?.content ?? "")).filter(Boolean).join(" · ");
      return text ? [{ kind: "Plan", text }] : [];
    }
    case "tool.call": case "tool.update":
      return [{ kind: "Tool", text: toolText(d.tool, clip) }];
    case "gate": {
      const result = d.result && typeof d.result === "object" ? (d.result as Record<string, unknown>) : null;
      if (!result) return [];
      // Matched against the raw text, shown as plain prose.
      const text = [result.verdict, result.summary, result.receiptText].filter((v) => typeof v === "string").join(" ");
      if (!text) return [];
      return [{ kind: "Proof", text, display: proofDisplayText(result) }];
    }
    default:
      return [];
  }
}

/** Bounded case-insensitive search across every run's title and stored events. What he typed word for word comes first. */
export function searchRuns(store: RunSearchStore, rawQuery: string, opts: {
  limit?: number;
  perSessionLimit?: number;
  maxEventsPerSession?: number;
  maxSessions?: number;
  maxTotalEvents?: number;
} = {}): RunSearchResponse {
  const parsed = parseRunSearchQuery(rawQuery);
  if (!parsed.ok) throw Object.assign(new Error(parsed.error), { status: 400 });
  const query = parsed.query;
  const limit = Math.max(1, Math.min(MAX_RUN_SEARCH_LIMIT, Math.trunc(opts.limit ?? DEFAULT_RUN_SEARCH_LIMIT) || DEFAULT_RUN_SEARCH_LIMIT));
  const perSessionLimit = Math.max(1, Math.min(limit, Math.trunc(opts.perSessionLimit ?? DEFAULT_RUN_SEARCH_PER_SESSION) || DEFAULT_RUN_SEARCH_PER_SESSION));
  const maxEventsPerSession = Math.max(1, Math.trunc(opts.maxEventsPerSession ?? DEFAULT_MAX_EVENTS_PER_SESSION) || DEFAULT_MAX_EVENTS_PER_SESSION);
  const maxSessions = Math.max(1, Math.trunc(opts.maxSessions ?? DEFAULT_MAX_SESSIONS) || DEFAULT_MAX_SESSIONS);
  const maxTotalEvents = Math.max(1, Math.trunc(opts.maxTotalEvents ?? DEFAULT_MAX_TOTAL_EVENTS) || DEFAULT_MAX_TOTAL_EVENTS);
  if (!query) return { query: "", results: [], truncated: false, sessionsScanned: 0, eventsScanned: 0 };

  const search = searcher(query);
  const results: RunSearchResult[] = [];
  let truncated = false;
  let sessionsScanned = 0;
  let eventsScanned = 0;

  const sessions = [...store.listSessions()].sort((a, b) => (b.updatedAt - a.updatedAt) || a.id.localeCompare(b.id));
  const add = (result: RunSearchResult): boolean => {
    if (results.length >= limit) {
      truncated = true;
      return false;
    }
    results.push(result);
    return true;
  };

  outer: for (const session of sessions as SessionRec[]) {
    // A chat in OpenCode has only its title here, and that costs nothing.
    if (!session.inOpenCode) {
      if (sessionsScanned >= maxSessions) {
        truncated = true;
        continue;
      }
      sessionsScanned++;
    }
    const sessionTitle = session.title || "Untitled run";
    let perSession = 0;
    const titleClip: Clip = { clipped: false };
    const titleMatch = snippetFor(sessionTitle, search, titleClip);
    if (titleClip.clipped) truncated = true;
    if (titleMatch) {
      if (!add({ sessionId: session.id, projectId: session.projectId, sessionTitle, seq: 0, kind: "Run", ...titleMatch, at: session.updatedAt || session.createdAt || 0 })) break;
      perSession++;
    }
    if (session.inOpenCode) continue;
    // Ask for one extra event so we can still report truncation, while the store only reads the
    // bounded tail of the log instead of parsing the whole file. Stores that ignore the limit
    // (test doubles) still take the slice path below with identical results.
    let events = store.readEvents(session.id, maxEventsPerSession + 1);
    if (events.length > maxEventsPerSession) {
      events = events.slice(-maxEventsPerSession);
      truncated = true;
    }
    let sessionFull = false;
    for (const ev of once(events)) {
      if (eventsScanned >= maxTotalEvents) {
        truncated = true;
        break outer;
      }
      eventsScanned++;
      const evClip: Clip = { clipped: false };
      const entries = eventTexts(ev, evClip);
      for (const entry of entries) {
        const entryClip: Clip = { clipped: false };
        let found = snippetFor(entry.text, search, entryClip);
        const displayClip: Clip = { clipped: false };
        if (found && entry.display) {
          const fromDisplay = snippetFor(entry.display, search, displayClip);
          if (fromDisplay) {
            found = fromDisplay;
          } else {
            const flat = flattenSearchText(entry.display);
            if (flat) found = { ...found, snippet: flat.slice(0, 150) + (flat.length > 150 ? "…" : "") };
          }
        }
        if (evClip.clipped || entryClip.clipped || displayClip.clipped) truncated = true;
        if (!found) continue;
        if (perSession >= perSessionLimit) {
          truncated = true;
          sessionFull = true;
          break;
        }
        if (!add({ sessionId: session.id, projectId: session.projectId, sessionTitle, seq: ev.seq || 0, kind: entry.kind, ...found, at: ev.at || 0 })) break outer;
        perSession++;
      }
      if (sessionFull) break;
    }
  }
  return { query, results: wordForWord(results), truncated, sessionsScanned, eventsScanned };
}
