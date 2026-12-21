import type { FleetEvent } from "./types.ts";
import {
  isRecord,
  type LessonCandidate,
  type LessonEvidence,
} from "./lessons-model.ts";
import { oneLine } from "./util.ts";

const MAX_RECEIPT = 2000;
const MAX_PROOF = 240;

export type GateInfo = { verdict: string; summary: string; proof: string; receipt: string; raw: Record<string, unknown> };

export function boundedReceipt(text: string): string {
  return text.length > MAX_RECEIPT ? text.slice(0, MAX_RECEIPT) : text;
}

export function gateInfo(events: FleetEvent[]): Map<string, GateInfo> {
  const out = new Map<string, GateInfo>();
  for (const ev of events) {
    if (ev.type !== "gate" || !isRecord(ev.data)) continue;
    const turnId = typeof ev.data.turnId === "string" ? ev.data.turnId : "";
    const result = ev.data.result;
    if (!turnId || !isRecord(result)) continue;
    const verdict = String(result.verdict || "");
    const summary = String(result.summary || "");
    if (!verdict) continue;
    out.set(turnId, {
      verdict,
      summary,
      proof: oneLine(verdict + ": " + summary, MAX_PROOF),
      receipt: boundedReceipt(String(result.receiptText || "")),
      raw: result,
    });
  }
  return out;
}

export function turnIds(events: FleetEvent[]): Set<string> {
  const ids = new Set<string>();
  for (const ev of events) {
    if (!isRecord(ev.data)) continue;
    if (ev.type === "turn.started" || ev.type === "turn.ended" || ev.type === "gate") {
      if (typeof ev.data.turnId === "string" && ev.data.turnId) ids.add(ev.data.turnId);
    }
  }
  return ids;
}

export function eventTurnId(ev: FleetEvent, current: string | null): string | null {
  if (isRecord(ev.data) && typeof ev.data.turnId === "string" && ev.data.turnId) return ev.data.turnId;
  return current;
}

function turnEvents(events: FleetEvent[], turnId: string): FleetEvent[] {
  const out: FleetEvent[] = [];
  let current: string | null = null;
  for (const ev of events) {
    if (isRecord(ev.data) && ev.type === "turn.started" && typeof ev.data.turnId === "string") current = ev.data.turnId;
    if (eventTurnId(ev, current) === turnId) out.push(ev);
  }
  return out;
}

function toolAt(ev: FleetEvent): Record<string, unknown> | null {
  if (!isRecord(ev.data)) return null;
  const tool = ev.data.tool ?? ev.data.toolCall;
  return isRecord(tool) ? tool : null;
}

function traceableFile(file: string, events: FleetEvent[], turnId: string): boolean {
  const idx = file.lastIndexOf(":");
  if (idx <= 0) return false;
  const filePath = file.slice(0, idx).trim();
  const lineText = file.slice(idx + 1);
  if (!filePath || !/^[1-9]\d*$/.test(lineText)) return false;
  const line = Number(lineText);
  for (const ev of turnEvents(events, turnId)) {
    const tool = toolAt(ev);
    if (!tool || !isRecord(tool.rawInput)) continue;
    const raw = tool.rawInput;
    if (typeof raw.path !== "string" || raw.path.trim() !== filePath) continue;
    if (typeof raw.line === "number" && Number.isInteger(raw.line) && raw.line === line) return true;
  }
  return false;
}

function traceableEvidence(
  sessionId: string,
  events: FleetEvent[],
  ev: LessonEvidence,
  turns: Set<string>,
  gates: Map<string, GateInfo>,
): boolean {
  if (!ev || ev.session_id !== sessionId || !turns.has(ev.turn_id)) return false;
  const gate = gates.get(ev.turn_id);
  if (ev.proof !== undefined && (!gate || ev.proof !== gate.proof)) return false;
  if (ev.receipt !== undefined && (!gate || ev.receipt !== gate.receipt)) return false;
  if (ev.file !== undefined && !traceableFile(ev.file, events, ev.turn_id)) return false;
  return true;
}

/** Drop every candidate whose evidence cannot be traced to real turns/events in this session. */
export function filterTraceableCandidates(
  sessionId: string,
  events: FleetEvent[],
  candidates: LessonCandidate[],
): LessonCandidate[] {
  const turns = turnIds(events);
  const gates = gateInfo(events);
  return candidates.filter((c) => {
    if (!Array.isArray(c.evidence) || !c.evidence.length) return false;
    return c.evidence.every((ev) => traceableEvidence(sessionId, events, ev, turns, gates));
  });
}
